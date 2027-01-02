// runDownloads (spec phase 6a, 4.4): table of contents, text, locked streak, errors, abort.
import { existsSync } from "node:fs";
import { afterEach, describe, expect, test, vi } from "vitest";
import { SourceLayoutChanged, SourceLimited, SourceNotFound, SourceRefused, SourceTransient } from "../sources/errors";
import { unusedClient } from "../sources/test-http";
import type { ChapterResult, Source, TocEntry } from "../sources/types";
import { acceptChapterText, type DownloadEvent, LOCKED_STREAK } from "./chapter-fetch";
import { runDownloads } from "./downloads";
import { chUrl, fakeSource, LONG } from "./fake-source";
import { type Ctx, makeLibrary } from "./test-helpers";
import { WakeSignal } from "./wake";

let c: Ctx | undefined;
afterEach(async () => {
  await c?.cleanup();
  c = undefined;
});

async function save(ctx: Ctx, src: Source, name: string): Promise<number> {
  const added = await ctx.lib.addStory({ name, sourceUrl: `https://example.test/${name}`, source: src.id });
  return ctx.lib.storyRow(added.slug).id as number;
}
const run = (ctx: Ctx, srcs: Source[], o: { enabled?: (id: string) => boolean; signal?: AbortSignal } = {}) => {
  const events: DownloadEvent[] = [];
  const p = runDownloads(ctx.lib, { sources: srcs, http: unusedClient, enabled: o.enabled ?? (() => true), signal: o.signal ?? new AbortController().signal, onEvent: (e) => events.push(e), tocCache: new Map() });
  return { p, events };
};
const entries = (n: number, from = 0): TocEntry[] => Array.from({ length: n }, (_, i) => ({ url: chUrl(from + i + 1), title: `Hồi ${from + i + 1}`, index: i + 1 }));
const states = (ctx: Ctx, id: number) => ctx.lib.db.all("SELECT fetch_state AS f, fetched_at AS t, fetch_error AS e FROM chapters WHERE story_id = ? ORDER BY position", id);

describe("acceptChapterText", () => {
  test("accepts enough text and gives a reason for short or empty text", () => {
    expect(acceptChapterText(LONG)).toBeNull();
    expect(acceptChapterText("ngắn")).toMatch(/quá ngắn/);
    expect(acceptChapterText("  \n ")).toMatch(/không có nội dung/);
    expect(acceptChapterText("a ".repeat(299))).not.toBeNull();
    expect(acceptChapterText("a ".repeat(300))).toBeNull();
  });
});

describe("runDownloads", () => {
  test("downloads toc then text, marks 5 locked in a row then infers the rest", async () => {
    c = await makeLibrary({ now: () => 1000 });
    c.lib.setSettings({ autoJob: true });
    const src = fakeSource();
    const id = await save(c, src, "a");
    const { p, events } = run(c, [src]);
    await p;
    const st = states(c, id);
    expect(st).toHaveLength(12);
    expect(st.slice(0, 6).every((r) => r.f === null)).toBe(true);
    expect(st.slice(6, 11).every((r) => r.f === "bi-khoa" && r.t !== null)).toBe(true);
    expect(st[11]).toMatchObject({ f: "bi-khoa", t: null });
    expect(src.calls.chapter).toHaveLength(11);
    expect(LOCKED_STREAK).toBe(5);
    expect(c.lib.storyById(id).toc_done).toBe(1);
    expect(existsSync(c.lib.textPath("a", c.lib.db.get("SELECT id FROM chapters WHERE story_id = ? AND position = 1", id)!.id as number))).toBe(true);
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM jobs")!.n).toBe(0);
    expect(src.calls.ctxs.every((x) => x.priority === "background")).toBe(true);
    expect(events.at(-1)).toEqual({ type: "idle" });
  });

  test("interleaves: the chapters of a toc page are downloaded before the next toc page", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    await save(c, src, "a");
    await run(c, [src]).p;
    expect(src.order).toEqual(["toc:1", "ch:1", "ch:2", "ch:3", "ch:4", "toc:2", "ch:5", "ch:6", "ch:7", "ch:8", "toc:3", "ch:9", "ch:10", "ch:11"]);
  });

  test("after LOCKED_STREAK locked chapters only the toc goes on; later pages add inferred bi-khoa without a request", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    src.pages = 5;
    src.chapterFn = async (n) => (n <= 2 ? { kind: "ok", text: LONG } : { kind: "locked" });
    const id = await save(c, src, "a");
    await run(c, [src]).p;
    expect(src.calls.chapter).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(src.order.filter((x) => x.startsWith("toc:"))).toHaveLength(5);
    const st = states(c, id);
    expect(st).toHaveLength(20);
    expect(st.slice(2, 7).every((r) => r.f === "bi-khoa" && r.t !== null)).toBe(true);
    expect(st.slice(7).every((r) => r.f === "bi-khoa" && r.t === null)).toBe(true);
    expect(c.lib.storyById(id).toc_done).toBe(1);
  });

  test("a resumed toc after the locked streak opens no chapter page", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    src.pages = 5;
    src.chapterFn = async (n) => (n <= 2 ? { kind: "ok", text: LONG } : { kind: "locked" });
    let fail = true;
    src.tocFn = (p) => {
      if (fail && p === 4) throw new SourceTransient("Fake", "mạng");
    };
    const id = await save(c, src, "a");
    await run(c, [src]).p;
    expect(c.lib.storyById(id).toc_done).toBe(0);
    expect(src.calls.chapter).toEqual([1, 2, 3, 4, 5, 6, 7]);
    fail = false;
    c.lib.resumeFetch(c.lib.storyById(id).slug);
    await run(c, [src]).p;
    expect(src.calls.chapter).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(states(c, id).slice(7).every((r) => r.f === "bi-khoa" && r.t === null)).toBe(true);
    expect(c.lib.storyById(id).toc_done).toBe(1);
  });

  test("a locked chapter between ok ones resets the streak", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    src.chapterFn = async (n) => (n % 3 === 0 ? { kind: "locked" } : { kind: "ok", text: LONG });
    const id = await save(c, src, "a");
    await run(c, [src]).p;
    expect(src.calls.chapter).toHaveLength(12);
    expect(states(c, id).filter((r) => r.f === "bi-khoa")).toHaveLength(4);
  });

  test("the content check turns a short text into loi-tai with a reason and goes on", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    src.chapterFn = async (n) => ({ kind: "ok", text: n === 2 ? "ngắn" : LONG });
    const id = await save(c, src, "a");
    await run(c, [src]).p;
    const st = states(c, id);
    expect(st[1]).toMatchObject({ f: "loi-tai" });
    expect(st[1].e).toMatch(/quá ngắn/);
    expect(st[2].f).toBeNull();
    expect(st.filter((r) => r.f === "loi-tai")).toHaveLength(1);
  });

  test("404 and empty chapters are loi-tai and the download goes on", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    src.chapterFn = async (n) => {
      if (n === 1) throw new SourceNotFound("Fake", "404");
      if (n === 2) return { kind: "ok", text: "" };
      return { kind: "ok", text: LONG };
    };
    const id = await save(c, src, "a");
    await run(c, [src]).p;
    const st = states(c, id);
    expect([st[0].f, st[1].f, st[2].f]).toEqual(["loi-tai", "loi-tai", null]);
    expect(st[0].e).toBeTruthy();
    expect(c.lib.storyById(id).fetch_error).toBeNull();
    expect(c.lib.sourceStops()).toEqual([]);
    expect(src.calls.chapter).toHaveLength(12);
  });

  test("a chapter that hits the limit stops the source at once and stays chua-tai", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    src.chapterFn = async (n) => {
      if (n === 3) throw new SourceLimited("Fake", 5_000);
      return { kind: "ok", text: LONG };
    };
    const id = await save(c, src, "a");
    const { p, events } = run(c, [src]);
    await p;
    expect(src.calls.chapter).toEqual([1, 2, 3]);
    expect(states(c, id).slice(0, 3).map((r) => r.f)).toEqual([null, null, "chua-tai"]);
    expect(c.lib.sourceStops()).toMatchObject([{ source: "fake-src", kind: "limited", retryAt: 5_000 }]);
    expect(c.lib.storyById(id).fetch_error).toBeNull();
    expect(events).toContainEqual(expect.objectContaining({ type: "source-stop", source: "fake-src", slug: "a", kind: "limited", retryAt: 5_000, status: 429 }));
    expect(events.some((e) => e.type === "story-error")).toBe(false);
    expect(events.at(-1)).toEqual({ type: "idle" });
    await run(c, [src]).p; // a second run without a click
    expect(src.calls.chapter).toEqual([1, 2, 3]);
  });

  test("a chapter lost to the network stops the source and stays chua-tai", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    src.chapterFn = async (n) => {
      if (n === 2) throw new SourceTransient("Fake", "mạng");
      return { kind: "ok", text: LONG };
    };
    const id = await save(c, src, "a");
    await run(c, [src]).p;
    expect(src.calls.chapter).toEqual([1, 2]);
    expect(states(c, id)[1]).toMatchObject({ f: "chua-tai", e: null });
    expect(c.lib.sourceStops()).toMatchObject([{ source: "fake-src", kind: "network", retryAt: null }]);
  });

  test("a toc page that fails stops the source; resuming reads on from that page", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    let fail = true;
    src.tocFn = (p) => {
      if (fail && p === 3) throw new SourceLimited("Fake", null);
    };
    const id = await save(c, src, "a");
    await run(c, [src]).p;
    expect(c.lib.storyById(id)).toMatchObject({ toc_done: 0, toc_next: 3, toc_pages: 3, fetch_error: null });
    expect(c.lib.sourceStops()).toMatchObject([{ kind: "limited", retryAt: null }]);
    fail = false;
    src.order.length = 0;
    c.lib.resumeFetch("a");
    await run(c, [src]).p;
    expect(src.order).toEqual(["toc:1", "toc:3", "ch:9", "ch:10", "ch:11"]);
    expect(c.lib.storyById(id)).toMatchObject({ toc_done: 1, toc_next: null });
    expect(c.lib.db.all("SELECT position FROM chapters WHERE story_id = ? ORDER BY position", id).map((r) => r.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  test("resuming finishes the pending chapters before the next toc page", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    let fail = true;
    src.chapterFn = async (n) => {
      if (fail && n === 3) throw new SourceLimited("Fake", null);
      return n <= 6 ? { kind: "ok", text: LONG } : { kind: "locked" };
    };
    const id = await save(c, src, "a");
    await run(c, [src]).p;
    expect(c.lib.storyById(id)).toMatchObject({ toc_next: 2 });
    fail = false;
    src.order.length = 0;
    c.lib.resumeFetch("a");
    await run(c, [src]).p;
    expect(src.order.slice(0, 5)).toEqual(["ch:3", "ch:4", "toc:1", "toc:2", "ch:5"]);
    expect(c.lib.storyById(id).toc_done).toBe(1);
  });

  test("a remembered page past the end, or a middle page with nothing new, reads again from page 1", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    src.entries = entries(12);
    const id = await save(c, src, "a");
    const urls = () => c!.lib.db.all("SELECT source_url AS u FROM chapters WHERE story_id = ? ORDER BY position", id).map((r) => r.u);
    // Past the end: the toc shrank to 2 pages while page 3 was remembered.
    c.lib.appendTocEntries(id, entries(8));
    c.lib.db.run("UPDATE chapters SET fetch_state = NULL WHERE story_id = ?", id);
    c.lib.setTocProgress(id, 3, 3);
    src.entries = entries(8);
    await run(c, [src]).p;
    expect(src.order).toEqual(["toc:1", "toc:2"]);
    expect(urls()).toEqual(entries(8).map((e) => e.url));
    expect(c.lib.storyById(id).toc_done).toBe(1);
    // A middle page with nothing new: page 2 of 3 is remembered but was in fact read already.
    c.lib.db.run("UPDATE stories SET toc_done = 0 WHERE id = ?", id);
    c.lib.setTocProgress(id, 2, 3);
    src.entries = entries(12);
    src.order.length = 0;
    await run(c, [src]).p;
    expect(src.order.filter((x) => x.startsWith("toc:"))).toEqual(["toc:1", "toc:2", "toc:2", "toc:3"]); // page 1 again costs no request
    expect(urls()).toEqual(entries(12).map((e) => e.url));
  });

  test("the last remembered page with nothing new just ends", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    const id = await save(c, src, "a");
    c.lib.appendTocEntries(id, entries(12));
    c.lib.db.run("UPDATE chapters SET fetch_state = NULL WHERE story_id = ?", id);
    c.lib.setTocProgress(id, 3, 3);
    await run(c, [src]).p;
    expect(src.order).toEqual(["toc:1", "toc:3"]);
    expect(c.lib.storyById(id).toc_done).toBe(1);
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM chapters WHERE story_id = ?", id)!.n).toBe(12);
  });

  test("a toc that grew while stopped: the old last page is read again, then the new pages", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    const id = await save(c, src, "a");
    c.lib.appendTocEntries(id, entries(10)); // the old last page 3 had 2 chapters
    c.lib.db.run("UPDATE chapters SET fetch_state = NULL WHERE story_id = ?", id);
    c.lib.setTocProgress(id, 4, 3);
    src.entries = entries(14);
    src.chapterFn = async () => ({ kind: "ok", text: LONG });
    await run(c, [src]).p;
    expect(src.order).toEqual(["toc:1", "toc:3", "ch:11", "ch:12", "toc:4", "ch:13", "ch:14"]);
    expect(c.lib.storyById(id).toc_done).toBe(1);
  });

  test("a chapter page with a changed layout: loi-tai, fetch_error on the story, source stopped; resuming goes past it", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    src.chapterFn = async (n) => {
      if (n === 3) throw new SourceLayoutChanged("Fake");
      return { kind: "ok", text: LONG };
    };
    const id = await save(c, src, "a");
    const { p, events } = run(c, [src]);
    await p;
    expect(states(c, id)[2]).toMatchObject({ f: "loi-tai" });
    expect(c.lib.storyById(id).fetch_error).toMatch(/giao diện/);
    expect(c.lib.sourceStops()).toMatchObject([{ kind: "layout" }]);
    expect(events.filter((e) => e.type === "story-error")).toHaveLength(1);
    src.order.length = 0;
    c.lib.resumeFetch("a");
    await run(c, [src]).p;
    expect(src.order).toEqual(["ch:4", "toc:1", "toc:2", "ch:5", "ch:6", "ch:7", "ch:8", "toc:3", "ch:9", "ch:10", "ch:11", "ch:12"]);
    expect(states(c, id)[2].f).toBe("loi-tai");
  });

  test("404 on the toc sets the error of that story only; the next story of the source goes on", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    let opened = 0;
    src.tocFn = (p) => {
      if (p === 1 && opened++ === 0) throw new SourceNotFound("Fake", "404");
    };
    const a = await save(c, src, "a");
    const b = await save(c, src, "b");
    const { p, events } = run(c, [src]);
    await p;
    expect(c.lib.storyById(a).fetch_error).toMatch(/không có trang này/);
    expect(c.lib.storyById(b)).toMatchObject({ toc_done: 1, fetch_error: null });
    expect(c.lib.sourceStops()).toEqual([]);
    expect(events.filter((e) => e.type === "story-error")).toHaveLength(1);
  });

  test("an unexpected error is kept on its story: no later run meets it again until the user resumes", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    const a = await save(c, src, "a");
    const b = await save(c, src, "b");
    const real = src.openToc;
    let broken = 0;
    src.openToc = async (u, ctx) => {
      if (!u.endsWith("/a")) return { pages: 1, read: async () => ({ entries: entries(2, 100), page: 1, pages: 1 }) };
      broken++;
      throw new TypeError("boom");
    };
    src.chapterFn = async () => ({ kind: "ok", text: LONG });
    const first = run(c, [src]);
    await first.p;
    await run(c, [src]).p;
    expect(broken).toBe(1);
    expect(first.events.filter((e) => e.type === "story-error")).toEqual([{ type: "story-error", slug: "a", message: "Lỗi không mong đợi: boom" }]);
    expect(c.lib.storyById(a).fetch_error).toBe("Lỗi không mong đợi: boom");
    expect(c.lib.sourceStops()).toEqual([]);
    expect(c.lib.storyById(b).toc_done).toBe(1);
    src.openToc = real;
    c.lib.resumeFetch("a");
    await run(c, [src]).p;
    expect(c.lib.storyById(a)).toMatchObject({ toc_done: 1, fetch_error: null });
  });

  test("one source stopped, the other finishes all its work", async () => {
    c = await makeLibrary();
    const one = fakeSource("one");
    const two = fakeSource("two");
    one.chapterFn = async () => {
      throw new SourceLimited("One", null);
    };
    const a = await save(c, one, "a");
    const b = await save(c, two, "b");
    await run(c, [one, two]).p;
    expect(one.calls.chapter).toEqual([1]);
    expect(c.lib.sourceStops().map((s) => s.source)).toEqual(["one"]);
    expect(c.lib.storyById(a).toc_done).toBe(0);
    expect(c.lib.storyById(b).toc_done).toBe(1);
    expect(two.calls.chapter).toHaveLength(11);
  });

  test("selected chapters of story B run between two chapters of story A, then A goes on without repeating a page", async () => {
    c = await makeLibrary();
    const srcA = fakeSource("sa");
    const srcB = fakeSource("sb");
    srcB.order = srcA.order;
    srcB.entries = entries(12, 100);
    srcB.chapterFn = async () => ({ kind: "locked" });
    const b = await save(c, srcB, "b");
    await run(c, [srcB]).p; // b: 12 chapters, all locked
    srcA.order.length = 0;
    const pick = c.lib.db.all("SELECT id FROM chapters WHERE story_id = ? AND position IN (8, 9) ORDER BY position", b).map((r) => r.id as number);
    srcB.chapterFn = async () => ({ kind: "ok", text: LONG });
    await save(c, srcA, "a");
    srcA.chapterFn = async (n) => {
      if (n === 2) expect(c!.lib.selectForDownload("b", pick)).toEqual({ queued: 2, skipped: 0 });
      return { kind: "ok", text: LONG };
    };
    await run(c, [srcA, srcB]).p;
    expect(srcA.order.slice(0, 7)).toEqual(["toc:1", "ch:1", "ch:2", "ch:108", "ch:109", "ch:3", "ch:4"]);
    expect(srcA.order.filter((x) => x === "toc:1")).toHaveLength(1);
    expect(srcA.order.filter((x) => x.startsWith("toc:"))).toEqual(["toc:1", "toc:2", "toc:3"]);
    expect(c.lib.db.all("SELECT fetch_state AS f, force_open AS o FROM chapters WHERE id IN (?, ?)", ...pick)).toEqual([{ f: null, o: 0 }, { f: null, o: 0 }]);
  });

  test("a selected chapter is opened while its story is paused, and nothing else of that story", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    let limit = true;
    src.chapterFn = async (n) => {
      if (limit && n === 3) throw new SourceLimited("Fake", null);
      return { kind: "ok", text: LONG };
    };
    const id = await save(c, src, "a");
    await run(c, [src]).p;
    limit = false;
    c.lib.pauseStory("a");
    const four = c.lib.db.get("SELECT id FROM chapters WHERE story_id = ? AND position = 4", id)!.id as number;
    c.lib.selectForDownload("a", [four]);
    src.order.length = 0;
    const { p, events } = run(c, [src]);
    await p;
    expect(src.order).toEqual(["ch:4"]);
    expect(states(c, id).map((r) => r.f)).toEqual([null, null, "chua-tai", null]);
    expect(events.at(-1)).toEqual({ type: "idle" });
  });

  test("a selected chapter keeps force_open when the source stops, and loses it once done, locked or failed", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    const id = await save(c, src, "a");
    await run(c, [src]).p; // 1-6 open, 7-12 locked
    const at = (pos: number) => c!.lib.db.get("SELECT id FROM chapters WHERE story_id = ? AND position = ?", id, pos)!.id as number;
    const row = (pos: number) => c!.lib.db.get("SELECT fetch_state AS f, force_open AS o FROM chapters WHERE id = ?", at(pos));
    expect(c.lib.selectForDownload("a", [at(3), at(7), at(8), at(9), at(10)])).toEqual({ queued: 4, skipped: 1 });
    src.order.length = 0;
    src.chapterFn = async (n) => {
      if (n === 7) return { kind: "ok", text: LONG };
      if (n === 8) return { kind: "locked" };
      if (n === 9) throw new SourceNotFound("Fake", "404");
      throw new SourceLimited("Fake", null);
    };
    await run(c, [src]).p;
    expect(src.order).toEqual(["ch:7", "ch:8", "ch:9", "ch:10"]);
    expect([row(7), row(8), row(9), row(10)]).toEqual([
      { f: null, o: 0 },
      { f: "bi-khoa", o: 0 },
      { f: "loi-tai", o: 0 },
      { f: "chua-tai", o: 1 },
    ]);
  });

  test("selected chapters or a story deleted while waiting are skipped and the run ends with idle", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    const a = await save(c, src, "a");
    const b = await save(c, src, "b");
    await run(c, [src]).p;
    const at = (id: number, pos: number) => c!.lib.db.get("SELECT id FROM chapters WHERE story_id = ? AND position = ?", id, pos)!.id as number;
    c.lib.selectForDownload("a", [at(a, 7), at(a, 8), at(a, 9)]);
    c.lib.selectForDownload("b", [at(b, 7)]);
    const doomed = at(a, 9);
    src.order.length = 0;
    src.chapterFn = async (n) => {
      if (n === 7 && src.order.length === 1) {
        await c!.lib.deleteChapter(doomed);
        await c!.lib.deleteStory("b");
      }
      return { kind: "locked" };
    };
    const { p, events } = run(c, [src]);
    await p;
    expect(src.order).toEqual(["ch:7", "ch:8"]);
    expect(events.some((e) => e.type === "story-error")).toBe(false);
    expect(events.at(-1)).toEqual({ type: "idle" });
  });

  test("an abort while a request waits writes no stop and leaves the chapter chua-tai", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    const ac = new AbortController();
    src.chapterFn = async (n, ctx) => {
      if (n < 2) return { kind: "ok", text: LONG };
      ctx.onWait?.({ why: "limit", until: 120_000 });
      setTimeout(() => ac.abort(), 5);
      return new Promise<ChapterResult>((_, rej) => ctx.signal!.addEventListener("abort", () => rej(new SourceTransient("Fake", "huỷ"))));
    };
    const id = await save(c, src, "a");
    const { p, events } = run(c, [src], { signal: ac.signal });
    await p;
    expect(states(c, id)[1]).toMatchObject({ f: "chua-tai", e: null });
    expect(c.lib.sourceStops()).toEqual([]);
    expect(c.lib.storyById(id).fetch_error).toBeNull();
    expect(events.some((e) => e.type === "source-stop" || e.type === "story-error" || e.type === "idle")).toBe(false);
  });

  test("a source waiting out its limit is parked: the other source finishes meanwhile, then the first goes on", async () => {
    c = await makeLibrary();
    const slow = fakeSource("slow");
    const fast = fakeSource("fast");
    fast.order = slow.order;
    fast.entries = entries(12, 100);
    let release!: () => void;
    const released = new Promise<void>((r) => (release = r));
    slow.chapterFn = async (n, ctx) => {
      if (n === 2) {
        // A per-hour limit: the request sleeps (inside PoliteClient) until the limit is raised or the hour ends.
        ctx.onWait?.({ why: "limit", until: Date.now() + 3_600_000 });
        await released;
      }
      return n <= 6 ? { kind: "ok", text: LONG } : { kind: "locked" };
    };
    fast.chapterFn = async (n) => {
      if (n === 111) setTimeout(release, 5); // the limit of `slow` is raised once `fast` made its last request
      return n <= 106 ? { kind: "ok", text: LONG } : { kind: "locked" };
    };
    const a = await save(c, slow, "a");
    const b = await save(c, fast, "b");
    const { p, events } = run(c, [slow, fast]);
    await p;
    const order = slow.order;
    expect(order.slice(0, 4)).toEqual(["toc:1", "ch:1", "ch:2", "toc:1"]);
    // Every request of `fast` came while `slow` waited in chapter 2.
    expect(order.indexOf("ch:111")).toBeLessThan(order.indexOf("ch:3"));
    expect(fast.calls.chapter).toHaveLength(11);
    expect(slow.calls.chapter).toHaveLength(11);
    expect(c.lib.storyById(a).toc_done).toBe(1);
    expect(c.lib.storyById(b).toc_done).toBe(1);
    expect(events.at(-1)).toEqual({ type: "idle" });
    expect(events.filter((e) => e.type === "story-done").map((e) => (e as { slug: string }).slug)).toEqual(["b", "a"]);
  });

  test("while one source is parked, a wake brings in new work of another source at once; Stop ends the parked request", async () => {
    c = await makeLibrary();
    const slow = fakeSource("slow");
    const fast = fakeSource("fast");
    slow.chapterFn = async (n, ctx) => {
      if (n === 2) {
        ctx.onWait?.({ why: "limit", until: Date.now() + 3_600_000 });
        await new Promise<never>((_, rej) => ctx.signal!.addEventListener("abort", () => rej(Object.assign(new Error("x"), { name: "AbortError" }))));
      }
      return { kind: "ok", text: LONG };
    };
    await save(c, slow, "a");
    const wake = new WakeSignal();
    const ac = new AbortController();
    const events: DownloadEvent[] = [];
    const p = runDownloads(c.lib, {
      sources: [slow, fast], http: unusedClient, enabled: () => true, signal: ac.signal, onEvent: (e) => events.push(e), tocCache: new Map(),
      wake,
    });
    await vi.waitFor(() => expect(slow.order).toContain("ch:2"));
    await save(c, fast, "b");
    wake.fire();
    await vi.waitFor(() => expect(fast.calls.chapter).toHaveLength(11));
    expect(events.some((e) => e.type === "idle")).toBe(false);
    ac.abort();
    await p;
    expect(c.lib.sourceStops()).toEqual([]);
    expect(events.some((e) => e.type === "source-stop" || e.type === "idle")).toBe(false);
  });

  test("a wake while another source is busy (not parked) is not lost: a story resumed after an error runs before that source ends", async () => {
    c = await makeLibrary();
    const long = fakeSource("long");
    const other = fakeSource("other");
    other.entries = entries(2, 100);
    const realToc = other.openToc;
    other.openToc = async () => {
      throw new TypeError("boom");
    };
    await save(c, other, "b");
    await save(c, long, "a");
    const wake = new WakeSignal();
    long.chapterFn = async (n) => {
      if (n === 3) {
        expect(c!.lib.storyById(c!.lib.storyRow("b").id as number).fetch_error).toMatch(/boom/);
        other.openToc = realToc;
        c!.lib.resumeFetch("b"); // "Tiếp tục"
        wake.fire();
      }
      return { kind: "ok", text: LONG };
    };
    other.chapterFn = async () => ({ kind: "ok", text: LONG });
    const events: DownloadEvent[] = [];
    await runDownloads(c.lib, {
      sources: [long, other], http: unusedClient, enabled: () => true, signal: new AbortController().signal, onEvent: (e) => events.push(e), tocCache: new Map(), wake,
    });
    expect(events.filter((e) => e.type === "story-done").map((e) => (e as { slug: string }).slug)).toContain("b");
    expect(events.at(-1)).toEqual({ type: "idle" });
  });

  test("an unexpected failure of the run itself ends the parked request before the run returns", async () => {
    c = await makeLibrary();
    const slow = fakeSource("slow");
    let ended = false;
    slow.chapterFn = async (n, ctx) => {
      if (n < 2) return { kind: "ok", text: LONG };
      ctx.onWait?.({ why: "limit", until: Date.now() + 3_600_000 });
      const real = c!.lib.sourceWork;
      c!.lib.sourceWork = () => {
        c!.lib.sourceWork = real;
        throw new Error("database is locked");
      };
      return new Promise<never>((_, rej) =>
        ctx.signal!.addEventListener("abort", () =>
          setTimeout(() => {
            ended = true;
            rej(Object.assign(new Error("x"), { name: "AbortError" }));
          }, 5),
        ),
      );
    };
    const id = await save(c, slow, "a");
    const { p } = run(c, [slow]);
    await expect(p).rejects.toThrow("database is locked");
    expect(ended).toBe(true);
    expect(states(c, id)[1]).toMatchObject({ f: "chua-tai", e: null });
    expect(c.lib.sourceStops()).toEqual([]);
    expect(c.lib.storyById(id).fetch_error).toBeNull();
  });

  test("onWait of a request becomes a wait event with the slug", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    src.chapterFn = async (n, ctx) => {
      if (n === 1) ctx.onWait?.({ why: "limit", until: 77_000 });
      return { kind: "ok", text: LONG };
    };
    await save(c, src, "a");
    const { p, events } = run(c, [src]);
    await p;
    expect(events.filter((e) => e.type === "wait")).toEqual([{ type: "wait", slug: "a", wait: { why: "limit", until: 77_000 } }]);
  });

  test("SourceRefused stops the source, the chapter stays chua-tai, and no further request goes to that source", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    src.chapterFn = async (n) => {
      if (n === 3) throw new SourceRefused("Fake", "403");
      return { kind: "ok", text: LONG };
    };
    const a = await save(c, src, "a");
    const b = await save(c, src, "b");
    const { p, events } = run(c, [src]);
    await p;
    expect(src.calls.chapter).toEqual([1, 2, 3]);
    expect(src.calls.toc).toBe(1);
    expect(c.lib.storyById(a).fetch_error).toBeNull();
    expect(c.lib.sourceStops()).toMatchObject([{ kind: "refused", message: expect.stringMatching(/từ chối/) }]);
    expect(states(c, a)[2].f).toBe("chua-tai");
    expect(c.lib.storyById(b).toc_done).toBe(0);
    expect(events.filter((e) => e.type === "source-stop")).toHaveLength(1);
    expect(events.some((e) => e.type === "story-error")).toBe(false);
  });

  test("SourceLayoutChanged in the toc stops the source for the run", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    src.tocFn = () => {
      throw new SourceLayoutChanged("Fake");
    };
    const a = await save(c, src, "a");
    await save(c, src, "b");
    await run(c, [src]).p;
    expect(src.calls.toc).toBe(1);
    expect(c.lib.storyById(a).fetch_error).toMatch(/giao diện/);
    expect(c.lib.sourceStops()).toMatchObject([{ kind: "layout" }]);
  });

  test("a disabled source is not called", async () => {
    c = await makeLibrary();
    const on = fakeSource("on");
    const off = fakeSource("off");
    await save(c, on, "a");
    const b = await save(c, off, "b");
    await run(c, [on, off], { enabled: (id) => id === "on" }).p;
    expect(off.calls.toc).toBe(0);
    expect(off.calls.chapter).toEqual([]);
    expect(c.lib.storyById(b).toc_done).toBe(0);
    expect(on.calls.toc).toBe(1);
  });

  test("aborting mid-chapter leaves it chua-tai and writes nothing", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    const ac = new AbortController();
    src.chapterFn = async (n, ctx) => {
      if (n < 3) return { kind: "ok", text: LONG };
      return new Promise<ChapterResult>((_, rej) => {
        ctx.signal!.addEventListener("abort", () => rej(new Error("aborted")));
        ac.abort();
      });
    };
    const id = await save(c, src, "a");
    const { p, events } = run(c, [src], { signal: ac.signal });
    await p;
    const st = states(c, id);
    expect([st[0].f, st[1].f, st[2].f, st[3].f]).toEqual([null, null, "chua-tai", "chua-tai"]);
    expect(st[2]).toMatchObject({ t: null, e: null });
    const third = c.lib.db.get("SELECT id FROM chapters WHERE story_id = ? AND position = 3", id)!.id as number;
    expect(existsSync(c.lib.textPath("a", third))).toBe(false);
    expect(events.some((e) => e.type === "idle")).toBe(false);
    expect(events.some((e) => e.type === "story-error")).toBe(false);
  });

  test("a story deleted mid-download is skipped without writing", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    let deleted = false;
    src.chapterFn = async (n) => {
      if (n === 2 && !deleted) {
        deleted = true;
        await c!.lib.deleteStory("a");
      }
      return { kind: "ok", text: LONG };
    };
    await save(c, src, "a");
    const b = await save(c, src, "b");
    const { p, events } = run(c, [src]);
    await p;
    expect(existsSync(c.lib.storyDir("a"))).toBe(false);
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM stories WHERE slug = 'a'")!.n).toBe(0);
    expect(events.some((e) => e.type === "story-error")).toBe(false);
    expect(states(c, b).slice(0, 6).every((r) => r.f === null)).toBe(true);
    expect(events.at(-1)).toEqual({ type: "idle" });
  });

  test("a transient failure in the toc keeps toc_done 0 and a rerun adds no duplicates", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    let fail = true;
    src.tocFn = (p) => {
      if (fail && p === 3) throw new SourceTransient("Fake", "mạng");
    };
    const id = await save(c, src, "a");
    const first = run(c, [src]);
    await first.p;
    expect(c.lib.storyById(id).toc_done).toBe(0);
    expect(c.lib.storyById(id).fetch_error).toBeNull();
    expect(c.lib.sourceStops()).toMatchObject([{ kind: "network", message: expect.stringMatching(/tạm thời không phản hồi/) }]);
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM chapters WHERE story_id = ?", id)!.n).toBe(8);
    expect(first.events.some((e) => e.type === "source-stop")).toBe(true);
    // Interleaved: the chapters of pages 1-2 were already fetched before page 3 failed.
    expect(src.calls.chapter).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    // Persisted: the next run leaves the source alone until "Tiếp tục".
    await run(c, [src]).p;
    expect(src.calls.toc).toBe(1);
    fail = false;
    c.lib.resumeFetch(c.lib.storyById(id).slug);
    await run(c, [src]).p;
    expect(c.lib.storyById(id).toc_done).toBe(1);
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM chapters WHERE story_id = ?", id)!.n).toBe(12);
    expect(c.lib.db.all("SELECT position FROM chapters WHERE story_id = ? ORDER BY position", id).map((r) => r.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  test("SourceNotFound in the toc also stops that story with a persisted error", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    src.tocFn = () => {
      throw new SourceNotFound("Fake", "404");
    };
    const id = await save(c, src, "a");
    await run(c, [src]).p;
    expect(c.lib.storyById(id).fetch_error).toMatch(/không có trang này/);
    expect(c.lib.storyById(id).toc_done).toBe(0);
  });

  test("two stories are done oldest first; events come in order and end with idle", async () => {
    let t = 1000;
    c = await makeLibrary({ now: () => t++ });
    const src = fakeSource();
    src.chapterFn = async () => ({ kind: "ok", text: LONG });
    await save(c, src, "a");
    await save(c, src, "b");
    const { p, events } = run(c, [src]);
    await p;
    const kinds = events.map((e) => (e.type === "story-start" ? `${e.type}:${e.slug}:${e.phase}` : e.type === "story-done" ? `${e.type}:${e.slug}` : e.type));
    expect(kinds.filter((k) => k.startsWith("story-"))).toEqual(["story-start:a:toc", "story-done:a", "story-start:b:toc", "story-done:b"]);
    expect(kinds.at(-1)).toBe("idle");
    expect(events.filter((e) => e.type === "toc-page")).toHaveLength(6);
    expect(events.filter((e) => e.type === "chapter-done")).toHaveLength(24);
    expect(kinds.indexOf("story-done:a")).toBeLessThan(kinds.indexOf("story-start:b:toc"));
  });

  test("autoJob on: still no job after a full download", async () => {
    c = await makeLibrary();
    c.lib.setSettings({ autoJob: true });
    const src = fakeSource();
    src.chapterFn = async () => ({ kind: "ok", text: LONG });
    await save(c, src, "a");
    await run(c, [src]).p;
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM jobs")!.n).toBe(0);
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM job_items")!.n).toBe(0);
  });
});

describe("runDownloads: three kinds of work", () => {
  const slugOf = (ctx: Ctx, id: number) => ctx.lib.storyById(id).slug as string;
  const flags = (ctx: Ctx, id: number) => ({
    check: ctx.lib.storyById(id).check_wanted as number,
    sync: ctx.lib.db.get("SELECT COUNT(*) AS n FROM chapters WHERE story_id = ? AND sync_wanted = 1", id)!.n as number,
  });

  test("a manual check comes before downloads and downloads before syncs, across stories", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    const a = await save(c, src, "a");
    const b = await save(c, src, "b");
    await run(c, [src]).p; // a and b fully downloaded
    const d = await save(c, src, "d"); // new: has download work
    c.lib.requestCheck(slugOf(c, a));
    c.lib.requestSync(slugOf(c, b));
    const { p, events } = run(c, [src]);
    await p;
    const at = (f: (e: DownloadEvent) => boolean) => events.findIndex(f);
    const dl = at((e) => e.type === "story-start" && e.slug === slugOf(c!, d));
    const ck = at((e) => e.type === "check-start" && e.slug === slugOf(c!, a));
    const sy = at((e) => e.type === "sync-chapter" && e.slug === slugOf(c!, b));
    expect(dl).toBeGreaterThanOrEqual(0);
    expect(ck).toBeGreaterThanOrEqual(0);
    expect(ck).toBeLessThan(dl);
    expect(dl).toBeLessThan(sy);
    expect(flags(c, a).check).toBe(0);
    expect(flags(c, b).sync).toBe(0);
  });

  test("a story downloaded in this run is checked in the same run when check_wanted", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    const id = await save(c, src, "a");
    c.lib.db.run("UPDATE stories SET check_wanted = 1 WHERE id = ?", id);
    const { p, events } = run(c, [src]);
    await p;
    const types = events.map((e) => e.type);
    expect(types.indexOf("story-done")).toBeGreaterThanOrEqual(0);
    expect(types.indexOf("check-start")).toBeGreaterThan(types.indexOf("story-done"));
    expect(types).toContain("check-done");
    expect(flags(c, id).check).toBe(0);
  });

  test("a disabled source keeps check_wanted and sync_wanted and is not called; enabling runs them", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    const id = await save(c, src, "a");
    await run(c, [src]).p;
    c.lib.requestCheck(slugOf(c, id));
    c.lib.requestSync(slugOf(c, id));
    const before = { toc: src.calls.toc, ch: src.calls.chapter.length };
    const off = run(c, [src], { enabled: () => false });
    await off.p;
    expect(src.calls.toc).toBe(before.toc);
    expect(src.calls.chapter).toHaveLength(before.ch);
    expect(flags(c, id)).toEqual({ check: 1, sync: 6 });
    const on = run(c, [src]);
    await on.p;
    expect(on.events.map((e) => e.type)).toEqual(expect.arrayContaining(["check-done", "sync-done"]));
    expect(flags(c, id)).toEqual({ check: 0, sync: 0 });
  });
});
