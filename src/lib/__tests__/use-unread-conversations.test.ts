import { describe, expect, it } from "vitest";
import {
  applyUnreadCardEvent,
  applyUnreadMessageInsert,
  computeUnreadCount,
  CONV_FORCE_UNREAD,
  isCardAllowedForOwner,
  type LatestMsgInfo,
} from "../../hooks/use-unread-conversations";

describe("use-unread-conversations incremental logic", () => {
  it("computes unread count accurately from in-memory map, ignoring groups and respecting read timestamps", () => {
    const latest = new Map<string, LatestMsgInfo>([
      ["584121234586", { direcao: "entrada", created_at: "2026-12-24T10:10:00.000Z" }],
      ["584149999999", { direcao: "saida", created_at: "2026-12-24T10:15:00.000Z" }],
      ["584241111111", { direcao: "entrada", created_at: "2026-12-24T10:00:00.000Z" }],
      ["120363000000@g.us", { direcao: "entrada", created_at: "2026-12-24T10:20:00.000Z" }],
    ]);

    const readMap: Record<string, string> = {
      // Read AFTER last message -> not unread
      "584241111111": "2026-12-24T10:05:00.000Z",
    };

    expect(computeUnreadCount(latest, null, readMap)).toBe(1);

    // Marking 584121234586 as read drops badge immediately to 0
    readMap["584121234586"] = "2026-12-24T10:11:00.000Z";
    expect(computeUnreadCount(latest, null, readMap)).toBe(0);
  });

  it("preserves CONV_FORCE_UNREAD both inside and outside latestByNumero (chats older than initial window)", () => {
    const latest = new Map<string, LatestMsgInfo>([
      ["584121234586", { direcao: "saida", created_at: "2026-12-24T10:10:00.000Z" }],
    ]);
    const readMap: Record<string, string> = {
      "584121234586": CONV_FORCE_UNREAD, // inside map even though last msg was outgoing
      "584140000000": CONV_FORCE_UNREAD, // outside initial window
      "999999@g.us": CONV_FORCE_UNREAD,  // group must still be ignored
    };

    expect(computeUnreadCount(latest, null, readMap)).toBe(2);
  });

  it("applyUnreadMessageInsert updates in memory only when newer and ignores groups", () => {
    const latest = new Map<string, LatestMsgInfo>();
    expect(
      applyUnreadMessageInsert(latest, {
        numero: "12345@g.us",
        direcao: "entrada",
        created_at: "2026-12-24T10:00:00.000Z",
      }),
    ).toBe(false);
    expect(latest.size).toBe(0);

    expect(
      applyUnreadMessageInsert(latest, {
        numero: "584121234586",
        direcao: "entrada",
        created_at: "2026-12-24T10:05:00.000Z",
      }),
    ).toBe(true);

    // Older out-of-order message does NOT overwrite newer state
    expect(
      applyUnreadMessageInsert(latest, {
        numero: "584121234586",
        direcao: "saida",
        created_at: "2026-12-24T10:01:00.000Z",
      }),
    ).toBe(false);
    expect(latest.get("584121234586")?.direcao).toBe("entrada");

    // Newer outgoing reply marks latest as outgoing -> badge drops to 0
    expect(
      applyUnreadMessageInsert(latest, {
        numero: "584121234586",
        direcao: "saida",
        created_at: "2026-12-24T10:06:00.000Z",
      }),
    ).toBe(true);
    expect(computeUnreadCount(latest, null, {})).toBe(0);
  });

  it("tracks onlyOwnerId permissions dynamically via crm_cards events including pending transfers", () => {
    const owner = "user-agent-1";
    const permitidos = new Set<string>();
    const latest = new Map<string, LatestMsgInfo>([
      ["584121234586", { direcao: "entrada", created_at: "2026-12-24T10:05:00.000Z" }],
    ]);

    expect(computeUnreadCount(latest, permitidos, {})).toBe(0);

    // Card assigned via pending transfer to agent-1
    expect(
      isCardAllowedForOwner(
        { owner_id: "user-other", transfer_status: "pendente", transfer_para_user_id: owner },
        owner,
      ),
    ).toBe(true);

    expect(
      applyUnreadCardEvent(
        permitidos,
        "UPDATE",
        { numero: "584121234586", owner_id: "user-other", transfer_status: "pendente", transfer_para_user_id: owner },
        null,
        owner,
      ),
    ).toBe(true);
    expect(computeUnreadCount(latest, permitidos, {})).toBe(1);

    // Card reassigned to someone else -> removed from permitidos
    expect(
      applyUnreadCardEvent(
        permitidos,
        "UPDATE",
        { numero: "584121234586", owner_id: "user-other", transfer_status: null, transfer_para_user_id: null },
        null,
        owner,
      ),
    ).toBe(true);
    expect(computeUnreadCount(latest, permitidos, {})).toBe(0);
  });
});
