// runDownloads (spec phase 6a, 4.4): table of contents, text, locked streak, errors, abort.
import { existsSync } from "node:fs";
import { afterEach, describe, expect, test } from "vitest";
import { SourceBadChapter, SourceLayoutChanged, SourceNotFound, SourceRefused, SourceTransient } from "../sources/errors";
import type { PoliteClient } from "../sources/http";
import type { ChapterResult, RenderPage, Source } from "../sources/types";
import { acceptChapterText, type DownloadEvent, LOCKED_STREAK, runDownloads } from "./downloads";
import { chUrl, fakeSource, LONG } from "./fake-source";
import { type Ctx, makeLibrary } from "./test-helpers";

let c: Ctx | undefined;
afterEach(async () => {
  await c?.cleanup();
  c = undefined;
});

async function save(ctx: Ctx, src: Source, name: string): Promise<number> {
  const added = await ctx.lib.addStory({ name, sourceUrl: `https://example.test/${name}`, source: src.id });
  return ctx.lib.storyRow(added.slug).id as number;
}
const run = (ctx: Ctx, srcs: Source[], o: { enabled?: (id: string) => boolean; signal?: AbortSignal; render?: RenderPage } = {}) => {
  const events: DownloadEvent[] = [];
  const p = runDownloads(ctx.lib, { sources: srcs, http: {} as PoliteClient, enabled: o.enabled ?? (() => true), signal: o.signal ?? new AbortController().signal, onEvent: (e) => events.push(e), render: o.render });
  return { p, events };
};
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
  test("runDownloads hands render to the source", async () => {
    c = await makeLibrary({ now: () => 1000 });
    const src = fakeSource();
    await save(c, src, "a");
    const render: RenderPage = async () => "";
    await run(c, [src], { render }).p;
    expect(src.calls.ctxs.length).toBeGreaterThan(0);
    expect(src.calls.ctxs.every((x) => x.render === render)).toBe(true);
  });

  test("a SourceBadChapter marks only that chapter loi-tai and the next one is downloaded", async () => {
    c = await makeLibrary({ now: () => 1000 });
    const src = fakeSource();
    src.entries = [1, 2, 3].map((i) => ({ url: chUrl(i), title: `Hồi ${i}`, index: i }));
    src.chapterFn = async (n) => {
      if (n === 2) throw new SourceBadChapter("nguồn", "vỡ chữ");
      return { kind: "ok", text: LONG };
    };
    const id = await save(c, src, "a");
    await run(c, [src]).p;
    const st = states(c, id);
    expect(st.map((r) => r.f)).toEqual([null, "loi-tai", null]);
    expect(st[1]!.e).toContain("vỡ chữ");
  });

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

  test("SourceNotFound and SourceTransient after retries give loi-tai and go on", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    src.chapterFn = async (n) => {
      if (n === 1) throw new SourceNotFound("Fake", "404");
      if (n === 2) throw new SourceTransient("Fake", "mạng");
      return { kind: "ok", text: LONG };
    };
    const id = await save(c, src, "a");
    await run(c, [src]).p;
    const st = states(c, id);
    expect([st[0].f, st[1].f, st[2].f]).toEqual(["loi-tai", "loi-tai", null]);
    expect(st[0].e).toBeTruthy();
    expect(c.lib.storyById(id).fetch_error).toBeNull();
  });

  test("SourceRefused stops the story with fetch_error, the chapter stays chua-tai, and no further request goes to that source", async () => {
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
    expect(c.lib.storyById(a).fetch_error).toMatch(/từ chối/);
    expect(states(c, a)[2].f).toBe("chua-tai");
    expect(c.lib.storyById(b).toc_done).toBe(0);
    expect(events.filter((e) => e.type === "story-error")).toHaveLength(1);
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
    expect(c.lib.storyById(id).fetch_error).toMatch(/tạm thời không phản hồi/);
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM chapters WHERE story_id = ?", id)!.n).toBe(8);
    expect(first.events.some((e) => e.type === "story-error")).toBe(true);
    // Interleaved: the chapters of pages 1-2 were already fetched before page 3 failed.
    expect(src.calls.chapter).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    // Persisted: the next run leaves the story alone until "Tải tiếp".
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

  test("TRANSIENT_STREAK chapters in a row lost to an unreachable source stop the story with a persisted message", async () => {
    c = await makeLibrary();
    const src = fakeSource("nguon");
    src.name = "Nguồn thử";
    src.chapterFn = async () => {
      throw new SourceTransient("Fake", "mạng");
    };
    const id = await save(c, src, "a");
    const { p, events } = run(c, [src]);
    await p;
    expect(src.calls.chapter).toEqual([1, 2, 3, 4, 5]);
    expect(c.lib.storyById(id).fetch_error).toBe("Mất kết nối tới Nguồn thử, bấm Tải tiếp để làm tiếp.");
    const st = states(c, id);
    expect(st.filter((r) => r.f === "loi-tai")).toHaveLength(5);
    // The outage hit while toc page 2 was in hand: the toc stops too and is taken up again on "Tải tiếp".
    expect(st.filter((r) => r.f === "chua-tai")).toHaveLength(3);
    expect(src.order).not.toContain("toc:3");
    expect(c.lib.storyById(id).toc_done).toBe(0);
    expect(events.filter((e) => e.type === "story-error")).toHaveLength(1);
  });

  test("a chapter that is not a transient failure resets the transient streak", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    src.chapterFn = async (n) => {
      if (n === 5) return { kind: "ok", text: "ngắn" }; // content-check failure, not an outage
      if (n <= 8) throw new SourceTransient("Fake", "mạng");
      return { kind: "ok", text: LONG };
    };
    const id = await save(c, src, "a");
    await run(c, [src]).p;
    expect(c.lib.storyById(id).fetch_error).toBeNull();
    expect(src.calls.chapter).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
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

  test("download work comes before checks and checks before syncs, across stories", async () => {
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
    expect(dl).toBeLessThan(ck);
    expect(ck).toBeLessThan(sy);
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
