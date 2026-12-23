import { describe, expect, it } from "vitest";
import { fetchPagedRows } from "../supabase-paging.server";

function createPagedBuilder(rows: Array<{ id: number }>, failAtOffset?: number) {
  return {
    range(start: number, end: number) {
      if (failAtOffset !== undefined && start === failAtOffset) {
        return Promise.resolve({ data: null, error: { message: "boom" } });
      }
      return Promise.resolve({ data: rows.slice(start, end + 1), error: null });
    },
  };
}

describe("fetchPagedRows", () => {
  it("returns all rows in a single page when count < pageSize", async () => {
    const rows = Array.from({ length: 3 }, (_, i) => ({ id: i + 1 }));
    const res = await fetchPagedRows(() => createPagedBuilder(rows), { pageSize: 10 });
    expect(res).toEqual(rows);
  });

  it("paginates across multiple pages beyond PGRST_DB_MAX_ROWS=1000", async () => {
    const rows = Array.from({ length: 2300 }, (_, i) => ({ id: i + 1 }));
    const res = await fetchPagedRows(() => createPagedBuilder(rows), { pageSize: 1000, maxRows: 5000 });
    expect(res).toHaveLength(2300);
    expect(res[0]).toEqual({ id: 1 });
    expect(res[2299]).toEqual({ id: 2300 });
  });

  it("respects maxRows cap and clamps pageSize to [1, 1000]", async () => {
    const rows = Array.from({ length: 1500 }, (_, i) => ({ id: i + 1 }));
    const seen: Array<[number, number]> = [];
    const res = await fetchPagedRows(
      () => ({
        range(start: number, end: number) {
          seen.push([start, end]);
          return Promise.resolve({ data: rows.slice(start, end + 1), error: null });
        },
      }),
      { pageSize: 5000, maxRows: 1200 },
    );
    expect(res).toHaveLength(1200);
    expect(seen).toEqual([
      [0, 999],
      [1000, 1199],
    ]);
  });

  it("throws when PostgREST returns an error on any page", async () => {
    const rows = Array.from({ length: 15 }, (_, i) => ({ id: i + 1 }));
    await expect(
      fetchPagedRows(() => createPagedBuilder(rows, 10), { pageSize: 10 }),
    ).rejects.toThrow("boom");
  });
});
