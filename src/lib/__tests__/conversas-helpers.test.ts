import { describe, expect, it, vi } from "vitest";
import {
  compareIsoDesc,
  insertMessageSorted,
  pruneMessagesMemory,
  reconcileOptimisticMessage,
  withJitter,
  type BasicChatMsg,
} from "../conversas-helpers";

describe("conversas-helpers", () => {
  it("withJitter stays within ±ratio bounds and enforces 250ms floor", () => {
    expect(withJitter(60_000, 0.15, () => 0)).toBe(51_000);
    expect(withJitter(60_000, 0.15, () => 0.5)).toBe(60_000);
    expect(withJitter(60_000, 0.15, () => 1)).toBe(69_000);
    expect(withJitter(100, 0.15, () => 0)).toBe(250);
  });

  it("insertMessageSorted keeps descending order for in-order and out-of-order messages and deduplicates by id", () => {
    const m1 = { id: "1", created_at: "2026-12-24T10:00:00.000Z" };
    const m2 = { id: "2", created_at: "2026-12-24T10:05:00.000Z" };
    const m3 = { id: "3", created_at: "2026-12-24T10:02:00.000Z" };

    let list = insertMessageSorted([], m1);
    list = insertMessageSorted(list, m2);
    expect(list.map((x) => x.id)).toEqual(["2", "1"]);

    // Out-of-order insert goes in the middle
    list = insertMessageSorted(list, m3);
    expect(list.map((x) => x.id)).toEqual(["2", "3", "1"]);

    // Dedupe by id
    const same = insertMessageSorted(list, m3);
    expect(same).toBe(list);
    expect(compareIsoDesc(m2.created_at, m1.created_at)).toBeLessThan(0);

    // AUD-01: mixed precision (with/without fractional ms) and +00:00 vs Z must compare chronologically
    expect(compareIsoDesc("2026-12-24T10:00:00.500Z", "2026-12-24T10:00:00Z")).toBeLessThan(0);
    expect(compareIsoDesc("2026-12-24T10:00:00Z", "2026-12-24T10:00:00.500Z")).toBeGreaterThan(0);
    expect(compareIsoDesc("2026-12-24T10:00:01+00:00", "2026-12-24T10:00:00.500Z")).toBeLessThan(0);
  });

  it("reconcileOptimisticMessage removes ONLY the 1 matching optimistic message during fast bursts (fixes || true bug)", () => {
    const revoke = vi.fn();
    const tmp1: BasicChatMsg = {
      id: "tmp-1",
      numero: "584121234586",
      direcao: "saida",
      texto: "Hola primero",
      created_at: "2026-12-24T10:00:01.000Z",
    };
    const tmp2: BasicChatMsg = {
      id: "tmp-2",
      numero: "584121234586",
      direcao: "saida",
      texto: "Hola segundo",
      created_at: "2026-12-24T10:00:02.000Z",
    };
    const tmpMedia: BasicChatMsg = {
      id: "tmp-3",
      numero: "584121234586",
      direcao: "saida",
      texto: null,
      midia_tipo: "imagem",
      midia_url: "blob:https://app.capiconversa.com/abc",
      created_at: "2026-12-24T10:00:03.000Z",
    };

    const initial = [tmpMedia, tmp2, tmp1];

    // Echo for first message arrives -> tmp-1 removed, tmp-2 and tmp-3 MUST survive
    const real1: BasicChatMsg = {
      id: "real-1",
      numero: "584121234586",
      direcao: "saida",
      texto: "Hola primero",
      created_at: "2026-12-24T10:00:01.500Z",
    };
    const after1 = reconcileOptimisticMessage(initial, real1, revoke);
    expect(after1.map((x) => x.id)).toEqual(["tmp-3", "tmp-2", "real-1"]);
    expect(revoke).not.toHaveBeenCalled();

    // Echo for media arrives -> tmp-3 removed and blob revoked, tmp-2 still survives
    const real3: BasicChatMsg = {
      id: "real-3",
      numero: "584121234586",
      direcao: "saida",
      texto: null,
      midia_tipo: "imagem",
      midia_url: "https://cdn.example.com/img.jpg",
      created_at: "2026-12-24T10:00:03.500Z",
    };
    const after3 = reconcileOptimisticMessage(after1, real3, revoke);
    expect(after3.map((x) => x.id)).toEqual(["real-3", "tmp-2", "real-1"]);
    expect(revoke).toHaveBeenCalledWith("blob:https://app.capiconversa.com/abc");
  });

  it("pruneMessagesMemory preserves active thread up to maxActive and latest message of every inactive thread", () => {
    const msgs: BasicChatMsg[] = [];
    for (let i = 0; i < 30; i++) {
      msgs.push({
        id: `a-${i}`,
        numero: "584121234586",
        direcao: "entrada",
        texto: `active ${i}`,
        created_at: `2026-12-24T10:${String(59 - i).padStart(2, "0")}:00.000Z`,
      });
    }
    for (let i = 0; i < 10; i++) {
      msgs.push({
        id: `b-${i}`,
        numero: "584149999999",
        direcao: "entrada",
        texto: `inactive ${i}`,
        created_at: `2026-12-24T09:${String(59 - i).padStart(2, "0")}:00.000Z`,
      });
    }

    const res = pruneMessagesMemory(msgs, "584121234586", 20, 1, 25);
    expect(res.didPrune).toBe(true);
    expect(res.pruned.filter((m) => m.numero === "584121234586")).toHaveLength(20);
    expect(res.pruned.filter((m) => m.numero === "584149999999")).toHaveLength(1);
    expect(res.pruned.find((m) => m.numero === "584149999999")?.id).toBe("b-0");
    expect(res.droppedNumeros).toContain("584149999999");

    // With maxPerInactive = 10 & higher threshold, multi-message unread bursts stay intact
    const noPrune = pruneMessagesMemory(msgs, "584121234586", 300, 10, 3500);
    expect(noPrune.didPrune).toBe(false);
    expect(noPrune.pruned).toBe(msgs);

    const keep10 = pruneMessagesMemory(msgs, "584121234586", 20, 5, 25);
    expect(keep10.didPrune).toBe(true);
    expect(keep10.pruned.filter((m) => m.numero === "584149999999")).toHaveLength(5);
  });
});
