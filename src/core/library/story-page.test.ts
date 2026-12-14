import { describe, expect, test } from "vitest";
import { InputError } from "./errors";
import {
  chapterGroup,
  checkPageSize,
  filterCounts,
  isSelectable,
  paginate,
  progressCounts,
  rangePreview,
  type GroupInput,
} from "./story-page";

const ch = (state: string, fetch: GroupInput["fetch"] = null, status?: string): GroupInput => ({ state, fetch, job: status ? { status } : null });

/** One chapter of every shape the story screen can meet. */
const mixed: GroupInput[] = [
  ch("chua-co-audio", "bi-khoa"),
  ch("chua-co-audio", "chua-tai"),
  ch("chua-co-audio", "loi-tai"),
  ch("co-audio", null, "loi"),
  ch("lech"),
  ch("mat-file"),
  ch("co-audio"),
  ch("chua-co-audio"),
  ch("chua-co-audio", null, "cho"),
  ch("chua-co-audio", null, "dang-lam"),
  ch("lech", null, "cho"),
  ch("co-audio", null, "dang-lam"),
];

test("chapterGroup follows the order: fetch state, job error, audio out of date, audio, the rest", () => {
  const table: [GroupInput, string][] = [
    [ch("co-audio", "bi-khoa", "loi"), "locked"],
    [ch("chua-co-audio", "chua-tai", "loi"), "pending"],
    [ch("chua-co-audio", "loi-tai"), "attn"],
    [ch("co-audio", null, "loi"), "attn"],
    [ch("lech"), "attn"],
    [ch("mat-file"), "attn"],
    [ch("co-audio"), "ok"],
    [ch("chua-co-audio"), "todo"],
    [ch("chua-co-audio", null, "cho"), "todo"],
  ];
  for (const [input, group] of table) expect(chapterGroup(input), JSON.stringify(input)).toBe(group);
});

test("isSelectable: has text and is not waiting or running in a job", () => {
  expect(isSelectable(ch("chua-co-audio"))).toBe(true);
  expect(isSelectable(ch("chua-co-audio", null, "dang-lam"))).toBe(false);
  expect(isSelectable(ch("chua-co-audio", null, "cho"))).toBe(false);
  expect(isSelectable(ch("chua-co-audio", null, "loi"))).toBe(true);
  expect(isSelectable(ch("chua-co-audio", "bi-khoa"))).toBe(false);
});

test("every chapter is in exactly one group", () => {
  const f = filterCounts(mixed);
  const pending = mixed.filter((c) => chapterGroup(c) === "pending").length;
  expect(f.all).toBe(mixed.length);
  expect(f.todo + f.ok + f.attn + f.locked + pending).toBe(f.all);
  const p = progressCounts(mixed);
  expect(p.total).toBe(mixed.length);
  expect(p.audio + p.text + p.pending + p.locked + p.fetchFailed).toBe(p.total);
  expect(p).toEqual({ total: 12, audio: 2, text: 7, pending: 1, locked: 1, fetchFailed: 1 });
});

describe("paginate", () => {
  const items = Array.from({ length: 120 }, (_, i) => i + 1);
  test("cuts one page out", () => {
    const p = paginate(items, 3, 50);
    expect(p).toMatchObject({ page: 3, pages: 3, total: 120 });
    expect(p.items).toHaveLength(20);
    expect(p.items[0]).toBe(101);
  });
  test("page past end returns last page", () => {
    expect(paginate(items, 9, 50).page).toBe(3);
  });
  test("page below 1 is page 1", () => {
    expect(paginate(items, 0, 50).page).toBe(1);
  });
  test("nothing to show is page 1 of 1", () => {
    expect(paginate([], 4, 50)).toEqual({ page: 1, pages: 1, total: 0, items: [] });
  });
});

test("checkPageSize allows 50, 100 and 200 only", () => {
  for (const size of [50, 100, 200]) expect(checkPageSize(size)).toBe(size);
  for (const size of [20, "50", 75]) {
    expect(() => checkPageSize(size)).toThrow(InputError);
    expect(() => checkPageSize(size)).toThrow("Cỡ trang phải là 50, 100 hoặc 200.");
  }
});

describe("rangePreview", () => {
  const five = [1, 2, 3, 4, 5].map((position) => ({ position, ...ch(position === 3 ? "co-audio" : "chua-co-audio") }));
  test("counts chapters to make and chapters already done", () => {
    expect(rangePreview(five, 2, 5)).toEqual({ ok: true, todo: 3, done: 1 });
    expect(rangePreview(five, 3, 3)).toEqual({ ok: true, todo: 0, done: 1 });
    expect(rangePreview(five, 1, 5)).toEqual({ ok: true, todo: 4, done: 1 });
  });
  test("chapters with no text yet are not counted as to make", () => {
    const withFetch = five.map((c) => ({ ...c, fetch: c.position >= 4 ? ("chua-tai" as const) : null }));
    expect(rangePreview(withFetch, 1, 5)).toEqual({ ok: true, todo: 2, done: 1 });
  });
  test("a reversed, out of range or non-integer range is not ok", () => {
    for (const [from, to] of [[0, 2], [3, 2], [1, 6], [1.5, 2], [1, NaN], [-1, 2]]) {
      expect(rangePreview(five, from!, to!), `${from}-${to}`).toEqual({ ok: false });
    }
    expect(rangePreview([], 1, 1)).toEqual({ ok: false });
  });
});
