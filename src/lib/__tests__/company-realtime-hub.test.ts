import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCompanyRealtimeHub } from "../company-realtime-hub";

function createMockSupabase() {
  const channels: Array<{
    name: string;
    handlers: Array<{ opts: any; cb: (p: any) => void }>;
    statusCb?: (s: string) => void;
  }> = [];
  const removed: string[] = [];

  const client = {
    channel(name: string) {
      const rec = {
        name,
        handlers: [] as Array<{ opts: any; cb: (p: any) => void }>,
        statusCb: undefined as ((s: string) => void) | undefined,
      };
      channels.push(rec);
      const api: any = {
        on(_kind: string, opts: any, cb: (p: any) => void) {
          rec.handlers.push({ opts, cb });
          return api;
        },
        subscribe(cb?: (s: string) => void) {
          rec.statusCb = cb;
          return api;
        },
      };
      return api;
    },
    removeChannel(ch: any) {
      const idx = channels.findIndex((c) => c.statusCb !== undefined || true);
      if (idx >= 0) removed.push(channels[idx]?.name ?? "unknown");
      void ch;
    },
  };

  function emit(companyId: string, table: string, eventType: "INSERT" | "UPDATE" | "DELETE", row: any) {
    const ch = channels.find((c) => c.name === `company-hub:${companyId}`);
    if (!ch) throw new Error(`channel not found for ${companyId}`);
    for (const h of ch.handlers) {
      if (h.opts.table !== table) continue;
      if (h.opts.event !== "*" && h.opts.event !== eventType) continue;
      h.cb({ eventType, new: eventType === "DELETE" ? null : row, old: eventType === "DELETE" ? row : null });
    }
  }

  function setStatus(companyId: string, status: string) {
    const ch = channels.find((c) => c.name === `company-hub:${companyId}`);
    if (!ch?.statusCb) throw new Error(`status callback missing for ${companyId}`);
    ch.statusCb(status);
  }

  return { client, channels, removed, emit, setStatus };
}

describe("company-realtime-hub", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens 1 single channel for 3 subscribers and removes it after grace period when all unsubscribe", () => {
    const mock = createMockSupabase();
    const hub = createCompanyRealtimeHub(mock.client, 2000);

    const u1 = hub.subscribeCompanyTable("comp-1", "mensagens", vi.fn(), ["INSERT"]);
    const u2 = hub.subscribeCompanyTable("comp-1", "crm_cards", vi.fn());
    const u3 = hub.subscribeCompanyTable("comp-1", "notificacao", vi.fn(), ["INSERT"]);

    expect(mock.channels).toHaveLength(1);
    expect(mock.channels[0].name).toBe("company-hub:comp-1");
    expect(hub._activeChannelCount()).toBe(1);

    u1();
    u2();
    expect(hub._activeChannelCount()).toBe(1);

    u3();
    // Still alive during grace period
    vi.advanceTimersByTime(1500);
    expect(hub._activeChannelCount()).toBe(1);

    // Closed after grace period expires
    vi.advanceTimersByTime(600);
    expect(hub._activeChannelCount()).toBe(0);
    expect(mock.removed).toHaveLength(1);
  });

  it("cancels scheduled close if a new subscriber joins during grace period", () => {
    const mock = createMockSupabase();
    const hub = createCompanyRealtimeHub(mock.client, 2000);

    const u1 = hub.subscribeCompanyTable("comp-1", "mensagens", vi.fn());
    u1();
    vi.advanceTimersByTime(1000);

    const u2 = hub.subscribeCompanyTable("comp-1", "crm_cards", vi.fn());
    vi.advanceTimersByTime(3000);

    expect(mock.channels).toHaveLength(1);
    expect(hub._activeChannelCount()).toBe(1);
    u2();
  });

  it("isolates listener exceptions so secondary failure never breaks message delivery", () => {
    const mock = createMockSupabase();
    const hub = createCompanyRealtimeHub(mock.client, 0);
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const bad = vi.fn(() => {
      throw new Error("boom in sounds");
    });
    const good = vi.fn();

    hub.subscribeCompanyTable("comp-1", "mensagens", bad, ["INSERT"]);
    hub.subscribeCompanyTable("comp-1", "mensagens", good, ["INSERT"]);

    mock.emit("comp-1", "mensagens", "INSERT", { id: "m1", numero: "584121234586" });

    expect(bad).toHaveBeenCalledTimes(1);
    expect(good).toHaveBeenCalledTimes(1);
    expect(good).toHaveBeenCalledWith(
      expect.objectContaining({ table: "mensagens", eventType: "INSERT", new: { id: "m1", numero: "584121234586" } }),
    );
    errSpy.mockRestore();
  });

  it("isolates companies strictly and closes channels immediately on resetCompanyHub", () => {
    const mock = createMockSupabase();
    const hub = createCompanyRealtimeHub(mock.client, 2000);

    const fnA = vi.fn();
    const fnB = vi.fn();
    hub.subscribeCompanyTable("comp-A", "mensagens", fnA, ["INSERT"]);
    hub.subscribeCompanyTable("comp-B", "mensagens", fnB, ["INSERT"]);

    mock.emit("comp-A", "mensagens", "INSERT", { id: "a1" });
    expect(fnA).toHaveBeenCalledTimes(1);
    expect(fnB).not.toHaveBeenCalled();

    hub.resetCompanyHub("comp-A");
    expect(hub._activeChannelCount()).toBe(1);
    expect(hub.getCompanyHubStatus("comp-A")).toBe("CLOSED");

    hub.resetCompanyHub();
    expect(hub._activeChannelCount()).toBe(0);
  });

  it("notifies status transitions (next, prev) accurately for adaptive reconnect", () => {
    const mock = createMockSupabase();
    const hub = createCompanyRealtimeHub(mock.client, 0);

    const transitions: Array<[string, string]> = [];
    const unsub = hub.subscribeCompanyHubStatus("comp-1", (next, prev) => {
      transitions.push([next, prev]);
    });

    mock.setStatus("comp-1", "SUBSCRIBED");
    mock.setStatus("comp-1", "CHANNEL_ERROR");
    mock.setStatus("comp-1", "SUBSCRIBED");

    expect(transitions).toEqual([
      ["SUBSCRIBED", "CONNECTING"],
      ["CHANNEL_ERROR", "SUBSCRIBED"],
      ["SUBSCRIBED", "CHANNEL_ERROR"],
    ]);
    expect(hub.getCompanyHubStatus("comp-1")).toBe("SUBSCRIBED");
    unsub();
  });
});
