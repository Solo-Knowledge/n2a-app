import { afterEach, describe, expect, test } from "vitest";
import type { PoliteClient } from "../sources/http";
import type { Source, SourceCtx } from "../sources/types";
import { saveFromSource } from "./downloads";
import { InputError, NotFound } from "./errors";
import { chapterText, type Ctx, makeLibrary, textFile } from "./test-helpers";
import {
  chapterGroup,
  checkPageSize,
  filterCounts,
  isSelectable,
  isTickable,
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

test("isTickable: a source story also ticks chapters with no text, to download them", () => {
  const c = { ...ch("chua-co-audio", "chua-tai"), sourceUrl: "u" as string | null };
  expect(isTickable(c, true)).toBe(true);
  expect(isTickable(c, false)).toBe(false);
  expect(isTickable({ ...c, fetch: "bi-khoa" }, true)).toBe(true);
  expect(isTickable({ ...c, gone: true }, true)).toBe(false);
  expect(isTickable({ ...c, sourceUrl: null }, true)).toBe(false);
  expect(isTickable({ ...ch("chua-co-audio", null, "cho"), sourceUrl: "u" }, true)).toBe(false); // has text, held by a job
  expect(isTickable({ ...ch("chua-co-audio"), sourceUrl: null }, false)).toBe(true);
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

describe("Library.storyPage", () => {
  let c: Ctx | undefined;
  afterEach(async () => {
    await c?.cleanup();
    c = undefined;
  });

  const URL1 = "https://example.test/truyen/kiem-lai";
  const source = { id: "fake-src", name: "Fake", home: "https://example.test", owns: () => true, story: async () => ({ url: URL1, name: "Kiếm Lai", description: "", genres: [], chapters: 3, chaptersApprox: false }) } as unknown as Source;
  const noHttp = { http: {} as PoliteClient, priority: "interactive" } as SourceCtx;

  async function addNormal(ctx: Ctx, slug: string, from: number, to: number) {
    for (let n = from; n <= to; n++) await ctx.lib.addChapter(slug, { input: await textFile(ctx.dir, `${n}.txt`, chapterText(n)) });
  }

  /** 3 source chapters (locked, failed, waiting) then `n` normal ones. */
  async function story(n: number) {
    c = await makeLibrary();
    c.lib.setSettings({ autoJob: false });
    const { slug } = await saveFromSource(c.lib, source, URL1, noHttp);
    const id = c.lib.storyRow(slug).id as number;
    c.lib.appendTocEntries(id, [1, 2, 3].map((i) => ({ url: `https://example.test/c/${i}`, title: `Hồi ${i}`, index: i })));
    c.lib.markTocDone(id);
    const [a, b] = c.lib.db.all("SELECT id FROM chapters WHERE story_id = ? ORDER BY position", id).map((r) => r.id as number);
    c.lib.setFetchState(a!, "bi-khoa");
    c.lib.setFetchState(b!, "loi-tai", "x");
    await addNormal(c, slug, 4, 3 + n);
    return { lib: c.lib, slug };
  }

  test("returns one page with counts over the whole story", async () => {
    const { lib, slug } = await story(7);
    const r = await lib.storyPage(slug, { filter: "all", page: 1, size: 50 });
    expect(r).toMatchObject({ slug, name: "Kiếm Lai", total: 10, page: 1, pages: 1, size: 50, ready: 7 });
    expect(r.filterCounts).toEqual({ all: 10, todo: 7, ok: 0, attn: 1, locked: 1 });
    expect(r.counts).toEqual({ total: 10, audio: 0, text: 7, pending: 1, locked: 1, fetchFailed: 1 });
    expect(r.chapters).toHaveLength(10);
    expect(r.chapters[0]).toMatchObject({ position: 1, fetch: "bi-khoa", selectable: false, job: null });
    expect(r.chapters[3]).toMatchObject({ position: 4, selectable: true });
    expect("chapterList" in r).toBe(false);
    const locked = await lib.storyPage(slug, { filter: "locked", page: 1, size: 50 });
    expect(locked.total).toBe(1);
    expect(locked.chapters.map((x) => x.position)).toEqual([1]);
    expect(locked.counts.total).toBe(10);
  });

  test("cuts 60 chapters into pages and refuses another size", async () => {
    const { lib, slug } = await story(57);
    const two = await lib.storyPage(slug, { filter: "all", page: 2, size: 50 });
    expect(two.chapters).toHaveLength(10);
    expect(two.chapters[0]!.position).toBe(51);
    expect((await lib.storyPage(slug, { filter: "all", page: 5, size: 50 })).page).toBe(2);
    await expect(lib.storyPage(slug, { filter: "all", page: 1, size: 30 })).rejects.toThrow(InputError);
  });

  test("chapterIds gives the selectable chapters of a filter; rangePreview matches the range job", async () => {
    const { lib, slug } = await story(4);
    const all = await lib.chapterIds(slug, "todo");
    expect(all).toHaveLength(4);
    expect(await lib.rangePreview(slug, 1, 4)).toEqual({ ok: true, todo: 1, done: 0 });
    const job = lib.createJob({ story: slug, range: { from: 1, to: 4 } });
    expect(job.chapters).toHaveLength(1);
    const left = await lib.chapterIds(slug, "todo");
    expect(left).toEqual(all.filter((id) => id !== job.chapters[0]));
    expect(await lib.rangePreview(slug, 4, 1)).toEqual({ ok: false });
  });

  test("chapterIds with tick also gives the chapters with no text of a source story", async () => {
    const { lib, slug } = await story(2);
    const page = await lib.storyPage(slug, { filter: "all", page: 1, size: 50 });
    expect(await lib.chapterIds(slug, "all", { tick: true })).toEqual(page.chapters.filter((x) => x.tickable).map((x) => x.id));
    expect(await lib.chapterIds(slug, "all", { tick: true })).toHaveLength(5);
    expect(await lib.chapterIds(slug, "all")).toHaveLength(2);
  });

  test("keptChapterIds drops the ids that are no longer chapters of the story", async () => {
    const { lib, slug } = await story(2);
    const [a, b] = await lib.chapterIds(slug, "todo");
    await lib.deleteChapter(a!);
    expect(lib.keptChapterIds(slug, [a!, b!, 9999])).toEqual([b]);
    expect(lib.keptChapterIds(slug, [])).toEqual([]);
  });

  test("storyChapter returns one chapter by position", async () => {
    const { lib, slug } = await story(2);
    expect(await lib.storyChapter(slug, 3)).toMatchObject({ position: 3, total: 5, selectable: false });
    await expect(lib.storyChapter(slug, 999)).rejects.toThrow(NotFound);
    // by id it follows the chapter, wherever it is now
    const { id } = await lib.storyChapter(slug, 4);
    await lib.deleteChapter((await lib.storyChapter(slug, 1)).id);
    expect(await lib.storyChapter(slug, 4, id)).toMatchObject({ id, position: 3 });
    await expect(lib.storyChapter(slug, 4, 99999)).rejects.toThrow(NotFound);
  });

  test("chapterPageOf gives the page of a chapter under a filter, or null when the filter leaves it out", async () => {
    const { lib, slug } = await story(2);
    // position 1 is locked, 3 still to be downloaded, 4 has text
    expect(await lib.chapterPageOf(slug, 4, "todo", 50)).toBe(1);
    expect(await lib.chapterPageOf(slug, 1, "locked", 50)).toBe(1);
    expect(await lib.chapterPageOf(slug, 3, "todo", 50)).toBeNull();
    expect(await lib.chapterPageOf(slug, 999, "all", 50)).toBeNull();
  });
});

describe("phase 6b groups", () => {
  test("conflict goes to attn", () => {
    expect(chapterGroup({ state: "co-audio", fetch: null, job: null, conflict: true })).toBe("attn");
  });
  test("gone without text goes to attn, gone with text keeps its audio group", () => {
    expect(chapterGroup({ state: "chua-co-audio", fetch: "bi-khoa", job: null, gone: true })).toBe("attn");
    expect(chapterGroup({ state: "chua-co-audio", fetch: "chua-tai", job: null, gone: true })).toBe("attn");
    expect(chapterGroup({ state: "co-audio", fetch: null, job: null, gone: true })).toBe("ok");
  });
});
