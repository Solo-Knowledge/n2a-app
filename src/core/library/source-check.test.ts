// checkStory (spec phase 6b): toc check, new chapters, the lock wall, abort, deleted story.
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { SourceLimited, SourceNotFound, SourceRefused, SourceTransient } from "../sources/errors";
import type { SourceHttp } from "../sources/http";
import { unusedClient } from "../sources/test-http";
import type { Source, SourceCtx, TocEntry } from "../sources/types";
import { type CheckSummary, type DownloadEvent, type SyncSummary } from "./chapter-fetch";
import { runDownloads } from "./downloads";
import { chUrl, fakeSource, LONG } from "./fake-source";
import { AUTO_AUDIO_CAP } from "./source-sync";
import { checkStory, checkTail, syncStory, takeFromSource, TOC_CACHE_MS, type TocCache } from "./source-check";
import { type Ctx, makeLibrary } from "./test-helpers";

let c: Ctx | undefined;
afterEach(async () => {
  await c?.cleanup();
  c = undefined;
});

const http = {} as SourceHttp;
const entriesTo = (n: number): TocEntry[] => Array.from({ length: n }, (_, i) => ({ url: chUrl(i + 1), title: `Hồi ${i + 1}`, index: i + 1 }));

let clock = 1000;
const drive = async (g: AsyncGenerator<void, void>) => {
  for await (const _ of g);
};
/** Runs the whole scheduler, as the app does. */
async function runAll(src: Source, cache: TocCache = new Map()) {
  const events: DownloadEvent[] = [];
  await runDownloads(c!.lib, { sources: [src], http: unusedClient, enabled: () => true, signal: new AbortController().signal, onEvent: (e) => events.push(e), tocCache: cache });
  return events;
}

/** A story saved and fully downloaded with runDownloads (12 chapters by default: 1-6 open, the rest locked). */
async function setup(o: { pages?: number; autoAudio?: boolean; open?: boolean } = {}) {
  clock = 1000;
  c = await makeLibrary({ now: () => clock });
  const src = fakeSource();
  if (o.pages) src.pages = o.pages;
  if (o.open) src.chapterFn = async () => ({ kind: "ok", text: LONG });
  const added = await c.lib.addStory({ name: "a", sourceUrl: "https://example.test/a", source: src.id });
  const id = c.lib.storyRow(added.slug).id as number;
  await runDownloads(c.lib, { sources: [src], http: unusedClient, enabled: () => true, signal: new AbortController().signal, onEvent: () => {}, tocCache: new Map() });
  if (o.autoAudio) c.lib.db.run("UPDATE stories SET auto_audio = 1 WHERE id = ?", id);
  src.calls.chapter.length = 0;
  src.order.length = 0;
  return { src, id, slug: added.slug };
}
async function check(src: Source, id: number, slug: string, signal = new AbortController().signal) {
  const events: DownloadEvent[] = [];
  const ctx: SourceCtx = { http, signal, priority: "background" };
  c!.lib.db.run("UPDATE stories SET check_wanted = 1 WHERE id = ?", id);
  await drive(checkStory(c!.lib, src, { storyId: id, slug, sourceUrl: "https://example.test/a" }, ctx, { signal, onEvent: (e) => events.push(e), tocCache: new Map() }));
  return events;
}
const story = (id: number) => c!.lib.storyById(id);
const done = (events: DownloadEvent[]) => (events.find((e) => e.type === "check-done") as { summary: CheckSummary } | undefined)?.summary;
const rows = (id: number) => c!.lib.db.all("SELECT position, fetch_state AS f, is_new AS n FROM chapters WHERE story_id = ? ORDER BY position", id);
const autoItems = () => c!.lib.db.get("SELECT COUNT(*) AS n FROM job_items ji JOIN jobs j ON j.id = ji.job_id WHERE j.kind = 'auto'")!.n as number;

describe("checkStory", () => {
  test("new chapters are added and downloaded; summary counts them", async () => {
    const { src, id, slug } = await setup();
    src.chapterFn = async () => ({ kind: "ok", text: LONG });
    src.entries = entriesTo(14);
    const events = await check(src, id, slug);
    expect(events[0]).toEqual({ type: "check-start", slug });
    expect(events.some((e) => e.type === "check-page")).toBe(true);
    const s = done(events)!;
    expect(s).toMatchObject({ added: 2, addedLocked: 2, unlocked: 8, queued: 0 });
    const r = rows(id);
    expect(r).toHaveLength(14);
    expect(r.every((x) => x.f === null)).toBe(true);
    expect(r.slice(12).every((x) => x.n === 1)).toBe(true);
    expect(story(id).check_wanted).toBe(0);
  });

  test("the lock wall moved back by 3: 3 + 5 chapter requests, 3 unlocked with text and is_new", async () => {
    const { src, id, slug } = await setup({ pages: 5 });
    src.chapterFn = async (n) => (n <= 9 ? { kind: "ok", text: LONG } : { kind: "locked" });
    const events = await check(src, id, slug);
    expect(src.calls.chapter).toEqual([7, 8, 9, 10, 11, 12, 13, 14]);
    const r = rows(id);
    expect(r.slice(6, 9).every((x) => x.f === null && x.n === 1)).toBe(true);
    expect(done(events)).toMatchObject({ unlocked: 3, added: 0 });
  });

  test("abort while reading the toc changes nothing and keeps check_wanted", async () => {
    const { src, id, slug } = await setup();
    const ac = new AbortController();
    src.entries = entriesTo(16);
    src.tocFn = () => ac.abort();
    const before = rows(id);
    const events = await check(src, id, slug, ac.signal);
    expect(rows(id)).toEqual(before);
    expect(story(id).check_wanted).toBe(1);
    expect(events.some((e) => e.type === "check-done" || e.type === "check-error")).toBe(false);
  });

  test("abort after the toc was applied keeps it applied, check_wanted 0, the new chapters stay chua-tai", async () => {
    const { src, id, slug } = await setup({ open: true });
    const ac = new AbortController();
    src.entries = entriesTo(16);
    src.chapterFn = async () => {
      ac.abort();
      return { kind: "ok", text: LONG };
    };
    const events = await check(src, id, slug, ac.signal);
    const r = rows(id);
    expect(r).toHaveLength(16);
    expect(r.slice(12).every((x) => x.f === "chua-tai")).toBe(true);
    expect(story(id).check_wanted).toBe(0);
    expect(events.some((e) => e.type === "check-done")).toBe(false);
    // The normal download picks the new chapters up, and the toc is not applied twice.
    src.chapterFn = async () => ({ kind: "ok", text: LONG });
    await runAll(src);
    expect(rows(id).slice(12).every((x) => x.f === null)).toBe(true);
    expect(rows(id)).toHaveLength(16);
  });

  test("an untrusted toc stops the story with fetch_error and changes nothing", async () => {
    const { src, id, slug } = await setup();
    src.entries = entriesTo(2);
    const before = rows(id);
    const events = await check(src, id, slug);
    expect(rows(id)).toEqual(before);
    expect(story(id).fetch_error).toMatch(/Mục lục/);
    expect(events.some((e) => e.type === "story-error")).toBe(true);
    expect(events.some((e) => e.type === "check-done")).toBe(false);
  });

  test("a transient toc error stops the source, keeps check_wanted, writes no check_error and leaves checked_at", async () => {
    const { src, id, slug } = await setup();
    clock = 5000;
    src.tocFn = () => {
      throw new SourceTransient("Fake", "mạng đứt");
    };
    c!.lib.requestCheck(slug);
    const events = await runAll(src);
    const s = story(id);
    expect(s.check_error).toBeNull();
    expect(s.checked_at).toBe(1000);
    expect(s.check_wanted).toBe(1);
    expect(s.fetch_error).toBeNull();
    expect(c!.lib.sourceStops()).toMatchObject([{ kind: "network" }]);
    expect(events.some((e) => e.type === "check-error" || e.type === "check-done")).toBe(false);
  });

  test("SourceRefused while opening the lock wall stops the source; the wall is left for the next check", async () => {
    const { src, id, slug } = await setup();
    src.chapterFn = async () => {
      throw new SourceRefused("Fake", "403");
    };
    c!.lib.requestCheck(slug);
    const events = await runAll(src);
    expect(src.calls.chapter).toEqual([7]);
    expect(story(id)).toMatchObject({ fetch_error: null, check_wanted: 0 });
    expect(c!.lib.sourceStops()).toMatchObject([{ kind: "refused" }]);
    expect(rows(id)[6]!.f).toBe("bi-khoa");
    expect(events.some((e) => e.type === "check-done")).toBe(false);
  });

  test("a limit while reading the toc keeps check_wanted and the pages read; the next run reads only the rest", async () => {
    const { src, id, slug } = await setup({ pages: 5 });
    const cache: TocCache = new Map();
    let fail = true;
    src.tocFn = (p) => {
      if (fail && p === 4) throw new SourceLimited("Fake", null);
    };
    c!.lib.requestCheck(slug);
    await runAll(src, cache);
    expect(src.order).toEqual(["toc:1", "toc:2", "toc:3"]); // page 4 failed before it was read
    expect(story(id).check_wanted).toBe(1);
    expect(c!.lib.sourceStops()).toMatchObject([{ kind: "limited" }]);
    expect([...cache.get(id)!.read.keys()].sort()).toEqual([1, 2, 3]);
    fail = false;
    src.order.length = 0;
    c!.lib.resumeFetch(slug);
    const events = await runAll(src, cache);
    expect(src.order.filter((x) => x.startsWith("toc:"))).toEqual(["toc:1", "toc:4", "toc:5"]);
    expect(done(events)).toMatchObject({ added: 0, gone: 0, retitled: 0 });
    expect(story(id).check_wanted).toBe(0);
    expect(cache.has(id)).toBe(false);
  });

  test("cached pages older than 24 h, or a new page count, are handled", async () => {
    const { src, id, slug } = await setup({ pages: 3 });
    const page = (p: number) => entriesTo(12).slice((p - 1) * 4, p * 4);
    // Older than 24 h: everything is read again.
    const cache: TocCache = new Map([[id, { at: clock - TOC_CACHE_MS - 1, pages: 3, read: new Map([[2, page(2)], [3, page(3)]]) }]]);
    c!.lib.requestCheck(slug);
    await runAll(src, cache);
    expect(src.order.filter((x) => x.startsWith("toc:"))).toEqual(["toc:1", "toc:2", "toc:3"]);
    // A new page count: the old last page is read again, the pages in between are used again.
    src.order.length = 0;
    src.entries = entriesTo(14);
    cache.set(id, { at: clock, pages: 3, read: new Map([[2, page(2)], [3, page(3)]]) });
    c!.lib.requestCheck(slug);
    const events = await runAll(src, cache);
    expect(src.order.filter((x) => x.startsWith("toc:"))).toEqual(["toc:1", "toc:3", "toc:4"]);
    expect(done(events)).toMatchObject({ added: 2, gone: 0 });
  });

  test("404 on the toc of a check sets fetch_error", async () => {
    const { src, id, slug } = await setup();
    src.tocFn = () => {
      throw new SourceNotFound("Fake", "404");
    };
    c!.lib.requestCheck(slug);
    const events = await runAll(src);
    expect(story(id).fetch_error).toMatch(/không có trang này/);
    expect(c!.lib.sourceStops()).toEqual([]);
    expect(events.some((e) => e.type === "story-error")).toBe(true);
  });

  test("a manual check of a paused story adds the new chapters and leaves them chua-tai", async () => {
    const { src, id, slug } = await setup();
    src.chapterFn = async () => ({ kind: "ok", text: LONG });
    src.entries = entriesTo(14);
    c!.lib.pauseStory(slug);
    c!.lib.requestCheck(slug);
    const events = await runAll(src);
    expect(src.calls.chapter).toEqual([]);
    expect(rows(id).slice(12).map((x) => x.f)).toEqual(["chua-tai", "chua-tai"]);
    expect(rows(id).slice(6, 12).every((x) => x.f === "bi-khoa")).toBe(true);
    expect(done(events)).toMatchObject({ added: 2, addedLocked: 0, unlocked: 0 });
    expect(story(id)).toMatchObject({ paused: 1, check_wanted: 0 });
  });

  test("auto_audio on: new and unlocked chapters with text are queued, at most 50 per check", async () => {
    const { src, id, slug } = await setup({ pages: 5, autoAudio: true, open: true });
    src.entries = entriesTo(80);
    const events = await check(src, id, slug);
    const s = done(events)!;
    expect(s.added).toBe(60);
    expect(s.queued).toBe(AUTO_AUDIO_CAP);
    expect(s.skippedAudio).toBe(60 - AUTO_AUDIO_CAP);
    expect(autoItems()).toBe(AUTO_AUDIO_CAP);
  });

  test("auto_audio on: chapters unlocked from the wall are queued too", async () => {
    const { src, id, slug } = await setup({ autoAudio: true });
    src.chapterFn = async () => ({ kind: "ok", text: LONG });
    src.entries = entriesTo(14);
    const s = done(await check(src, id, slug))!;
    expect(s).toMatchObject({ added: 2, unlocked: 8, queued: 8, skippedAudio: 0 });
  });

  test("auto_audio off: no job", async () => {
    const { src, id, slug } = await setup();
    src.chapterFn = async () => ({ kind: "ok", text: LONG });
    src.entries = entriesTo(14);
    const events = await check(src, id, slug);
    expect(done(events)!.queued).toBe(0);
    expect(autoItems()).toBe(0);
  });

  test("a locked chapter that answers 404 is marked loi-tai and the walk goes on", async () => {
    const { src, id, slug } = await setup();
    src.chapterFn = async (n) => {
      if (n === 7) throw new SourceNotFound("x", "HTTP 404");
      return n <= 9 ? { kind: "ok", text: LONG } : { kind: "locked" };
    };
    const events = await check(src, id, slug);
    expect(rows(id).slice(6, 9).map((x) => x.f)).toEqual(["loi-tai", null, null]);
    expect(done(events)).toMatchObject({ unlocked: 2 });
    expect(story(id).check_error).toBeNull();
  });

  test("chapters answering 404 count towards the streak that ends the walk", async () => {
    const { src, id, slug } = await setup({ pages: 5 });
    src.chapterFn = async () => {
      throw new SourceNotFound("x", "HTTP 404");
    };
    const events = await check(src, id, slug);
    expect(src.calls.chapter).toEqual([7, 8, 9, 10, 11]);
    expect(done(events)).toMatchObject({ unlocked: 0 });
  });

  test("turning auto_audio off drops the flags waiting on locked chapters", async () => {
    const { src, id, slug } = await setup({ autoAudio: true });
    src.entries = entriesTo(13); // chapter 13 is new and still locked, so its flag waits
    await check(src, id, slug);
    c!.lib.setSourceOptions(slug, { autoAudio: false });
    src.chapterFn = async () => ({ kind: "ok", text: LONG });
    c!.lib.retryLocked(c!.lib.db.get("SELECT id FROM chapters WHERE story_id = ? AND position = 13", id)!.id as number);
    await runAll(src);
    expect(rows(id)[12]!.f).toBeNull();
    expect(autoItems()).toBe(0);
  });

  test("force_open: a chapter after the locked streak is opened and does not extend the streak", async () => {
    const { src, id, slug } = await setup({ pages: 5 });
    // chapter 20 was inferred locked; the user asked for it to be opened.
    c!.lib.db.run("UPDATE chapters SET fetch_state = 'chua-tai', force_open = 1 WHERE story_id = ? AND position = 20", id);
    src.chapterFn = async (n) => (n === 20 ? { kind: "ok", text: LONG } : { kind: "locked" });
    await check(src, id, slug);
    expect(src.calls.chapter).toContain(20);
    const r = c!.lib.db.get("SELECT fetch_state AS f, force_open AS o FROM chapters WHERE story_id = ? AND position = 20", id)!;
    expect(r).toMatchObject({ f: null, o: 0 });
    // 20 never counted: the wall walk (7..11 locked) stopped after 5 requests.
    expect(src.calls.chapter.filter((n) => n !== 20)).toEqual([7, 8, 9, 10, 11]);
  });

  test("a story deleted during the check writes nothing and does not throw", async () => {
    const { src, id, slug } = await setup();
    src.entries = entriesTo(16);
    src.chapterFn = async () => {
      c!.lib.db.run("DELETE FROM chapters WHERE story_id = ?", id);
      c!.lib.db.run("DELETE FROM stories WHERE id = ?", id);
      return { kind: "ok", text: LONG };
    };
    const events = await check(src, id, slug).catch((e) => {
      throw e;
    });
    expect(c!.lib.db.get("SELECT COUNT(*) AS n FROM chapters")!.n).toBe(0);
    expect(events.some((e) => e.type === "check-done" || e.type === "check-error" || e.type === "story-error")).toBe(false);
  });
});

describe("syncStory", () => {
  const A = (n: number) => `${LONG}Bản gốc ${n}.`;
  const B = (n: number) => `${LONG}Bản nguồn mới ${n}.`;
  const row = (id: number, pos: number) => c!.lib.db.get("SELECT * FROM chapters WHERE story_id = ? AND position = ?", id, pos)!;
  const fileOf = (slug: string, r: Record<string, unknown>) => readFile(c!.lib.textPath(slug, r.id as number), "utf8");
  /** A hand edit goes through updateChapter, which reads a file. */
  async function edit(chapterId: number, text: string) {
    const f = join(await mkdtemp(join(tmpdir(), "n2a-edit-")), "e.txt");
    await writeFile(f, text, "utf8");
    await c!.lib.updateChapter(chapterId, f);
  }
  async function open() {
    const t = await setup({ open: true });
    t.src.chapterFn = async (n) => ({ kind: "ok", text: A(n) });
    // Re-sync the stored text with the A texts: make every chapter "in step".
    await sync(t.src, t.id, t.slug);
    return t;
  }
  async function sync(src: Source, id: number, slug: string, signal = new AbortController().signal, range?: { from: number; to: number }) {
    const events: DownloadEvent[] = [];
    const ctx: SourceCtx = { http, signal, priority: "background" };
    c!.lib.requestSync(slug, range);
    await drive(syncStory(c!.lib, src, { storyId: id, slug }, ctx, { signal, onEvent: (e) => events.push(e) }));
    return events;
  }
  const summary = (ev: DownloadEvent[]) => (ev.find((e) => e.type === "sync-done") as { summary: SyncSummary } | undefined)?.summary;

  test("sync: same / source changed / edited and source same / edited and source changed", async () => {
    const { src, id, slug } = await open();
    const edited = `${LONG}Tôi sửa.`;
    for (const n of [3, 4]) {
      const r = row(id, n);
      await edit(r.id as number, edited + n);
    }
    // chapter 2 has audio.
    await mkdir(c!.lib.outDir(slug), { recursive: true });
    await writeFile(join(c!.lib.outDir(slug), "x.mp3"), "a");
    await writeFile(join(c!.lib.outDir(slug), "x.srt"), "a");
    c!.lib.db.run("UPDATE chapters SET audio_file = 'x', audio_text_hash = text_hash WHERE story_id = ? AND position = 2", id);
    src.chapterFn = async (n) => {
      if (n === 2) return { kind: "ok", text: B(n) }; // source changed, unedited
      if (n === 3) return { kind: "ok", text: A(n) }; // edited, source same
      if (n === 4) return { kind: "ok", text: B(n) }; // edited, source changed
      return { kind: "ok", text: A(n) };
    };
    const ev = await sync(src, id, slug);
    expect(summary(ev)).toEqual({ total: 12, updated: 1, outdatedAudio: 1, conflicts: 1, same: 10, locked: 0, failed: 0 });
    const r2 = row(id, 2);
    expect(await fileOf(slug, r2)).toBe(B(2));
    expect(r2.text_hash).toBe(r2.source_hash);
    expect(c!.lib.chapterStatus(r2, c!.lib.storyById(id), c!.lib.settingsRow()).state).toBe("lech");
    const r3 = row(id, 3);
    expect(await fileOf(slug, r3)).toBe(edited + 3);
    expect(r3.conflict_hash).toBeNull();
    const r4 = row(id, 4);
    expect(await fileOf(slug, r4)).toBe(edited + 4);
    expect(r4.conflict_hash).not.toBeNull();
    expect(c!.lib.db.get("SELECT COUNT(*) AS n FROM chapters WHERE sync_wanted = 1")!.n).toBe(0);
    expect(ev.filter((e) => e.type === "sync-chapter")).toHaveLength(12);
  });

  test("sync never overwrites a chapter edited while its page was loading", async () => {
    const { src, id, slug } = await open();
    const target = row(id, 2).id as number;
    src.chapterFn = async (n) => {
      if (n === 2) await edit(target, `${LONG}Người dùng sửa giữa chừng.`);
      return { kind: "ok", text: B(n) };
    };
    const ev = await sync(src, id, slug, undefined, { from: 2, to: 2 });
    expect(await fileOf(slug, row(id, 2))).toBe(`${LONG}Người dùng sửa giữa chừng.`);
    expect(summary(ev)).toMatchObject({ total: 1, updated: 0, same: 1 });
    expect(row(id, 2).sync_wanted).toBe(0);
  });

  test("a chapter now locked at the source keeps its text", async () => {
    const { src, id, slug } = await open();
    src.chapterFn = async (n) => (n === 5 ? { kind: "locked" } : { kind: "ok", text: A(n) });
    const ev = await sync(src, id, slug);
    expect(summary(ev)).toMatchObject({ locked: 1, same: 11 });
    expect(row(id, 5).fetch_state).toBeNull();
    expect(await fileOf(slug, row(id, 5))).toBe(A(5));
  });

  test("a local write error fails that chapter only: its flag is cleared and the run goes on", async () => {
    c = await makeLibrary({ now: () => 1000, fsOps: { rename: async (a, b) => { if (blocked && b.endsWith(`${sep}${blocked}.txt`)) throw Object.assign(new Error("EPERM"), { code: "EPERM" }); return (await import("node:fs/promises")).rename(a, b); } } });
    let blocked = "";
    const src = fakeSource();
    src.chapterFn = async (n) => ({ kind: "ok", text: A(n) });
    const added = await c.lib.addStory({ name: "a", sourceUrl: "https://example.test/a", source: src.id });
    const id = c.lib.storyRow(added.slug).id as number;
    await runDownloads(c.lib, { sources: [src], http: unusedClient, enabled: () => true, signal: new AbortController().signal, onEvent: () => {}, tocCache: new Map() });
    src.chapterFn = async (n) => ({ kind: "ok", text: B(n) });
    src.calls.chapter.length = 0;
    blocked = String(row(id, 2).id);
    const ev = await sync(src, id, added.slug);
    expect(summary(ev)).toMatchObject({ failed: 1, updated: 11 });
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM chapters WHERE sync_wanted = 1")!.n).toBe(0);
    expect(src.calls.chapter.filter((n) => n === 2)).toHaveLength(1);
    expect(await fileOf(added.slug, row(id, 2))).toBe(A(2));
  });

  test("a limit while syncing keeps sync_wanted of the chapters not done, including the one in hand", async () => {
    const { src, id, slug } = await open();
    src.chapterFn = async (n) => {
      if (n === 4) throw new SourceLimited("Fake", null);
      return { kind: "ok", text: A(n) };
    };
    c!.lib.requestSync(slug);
    const ev = await runAll(src);
    expect(summary(ev)).toBeUndefined();
    expect(ev.some((e) => e.type === "story-error")).toBe(false);
    expect(c!.lib.storyById(id).fetch_error).toBeNull();
    expect(c!.lib.sourceStops()).toMatchObject([{ kind: "limited" }]);
    const left = c!.lib.db.all("SELECT position FROM chapters WHERE story_id = ? AND sync_wanted = 1 ORDER BY position", id).map((r) => r.position);
    expect(left).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  test("abort mid-sync keeps sync_wanted on the rest", async () => {
    const { src, id, slug } = await open();
    const ac = new AbortController();
    src.chapterFn = async (n) => {
      if (n === 4) ac.abort();
      return { kind: "ok", text: A(n) };
    };
    const ev = await sync(src, id, slug, ac.signal);
    expect(summary(ev)).toBeUndefined();
    const left = c!.lib.db.all("SELECT position FROM chapters WHERE story_id = ? AND sync_wanted = 1 ORDER BY position", id).map((r) => r.position);
    expect(left).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  test("resolveConflict mine, then a sync with an unchanged source gives kept-edit", async () => {
    const { src, id, slug } = await open();
    const r = row(id, 3);
    await edit(r.id as number, `${LONG}Sửa tay.`);
    src.chapterFn = async (n) => ({ kind: "ok", text: B(n) });
    await sync(src, id, slug, undefined, { from: 3, to: 3 });
    expect(row(id, 3).conflict_hash).not.toBeNull();
    c!.lib.resolveConflict(r.id as number, "mine");
    expect(row(id, 3).conflict_hash).toBeNull();
    const before = row(id, 3);
    const ev = await sync(src, id, slug, undefined, { from: 3, to: 3 });
    expect(summary(ev)).toMatchObject({ same: 1, conflicts: 0, updated: 0 });
    expect(row(id, 3).text_hash).toBe(before.text_hash);
    expect(row(id, 3).conflict_hash).toBeNull();
    expect(await fileOf(slug, row(id, 3))).toBe(`${LONG}Sửa tay.`);
  });

  test("takeFromSource overwrites and clears the conflict", async () => {
    const { src, id, slug } = await open();
    const r = row(id, 3);
    await edit(r.id as number, `${LONG}Sửa tay.`);
    src.chapterFn = async (n) => ({ kind: "ok", text: B(n) });
    await sync(src, id, slug, undefined, { from: 3, to: 3 });
    await takeFromSource(c!.lib, src, r.id as number, { http, signal: new AbortController().signal, priority: "interactive" });
    const after = row(id, 3);
    expect(await fileOf(slug, after)).toBe(B(3));
    expect(after.conflict_hash).toBeNull();
    expect(after.text_hash).toBe(after.source_hash);
    const left = (await readdir(join(c!.lib.storyDir(slug), "text"))).filter((f) => f.startsWith(".new-"));
    expect(left).toEqual([]);
    src.chapterFn = async () => ({ kind: "locked" });
    await expect(takeFromSource(c!.lib, src, r.id as number, { http, signal: new AbortController().signal, priority: "interactive" })).rejects.toThrow(/bị khoá ở nguồn/);
  });

  test("previewSync counts only chapters with text from the source; a bad range is refused", async () => {
    const { id, slug } = await setup(); // 1-6 open, 7-12 locked
    expect(c!.lib.previewSync(slug)).toMatchObject({ chapters: 6 });
    expect(c!.lib.previewSync(slug, { from: 5, to: 9 })).toMatchObject({ chapters: 2 });
    c!.lib.db.run("UPDATE chapters SET gone_at = 1 WHERE story_id = ? AND position = 1", id);
    c!.lib.db.run("UPDATE chapters SET source_url = NULL WHERE story_id = ? AND position = 2", id);
    expect(c!.lib.previewSync(slug).chapters).toBe(4);
    expect(() => c!.lib.previewSync(slug, { from: 0, to: 3 })).toThrow("Khoảng chương phải từ 1 đến 12.");
    expect(() => c!.lib.requestSync(slug, { from: 3, to: 13 })).toThrow(/từ 1 đến 12/);
    expect(c!.lib.requestSync(slug)).toBe(4);
  });

  test("a story deleted mid-sync writes nothing", async () => {
    const { src, id, slug } = await open();
    src.chapterFn = async (n) => {
      if (n === 2) await c!.lib.deleteStory(slug);
      return { kind: "ok", text: B(n) };
    };
    const ev = await sync(src, id, slug);
    expect(c!.lib.db.get("SELECT COUNT(*) AS n FROM chapters")!.n).toBe(0);
    expect(summary(ev)).toBeUndefined();
  });
});

describe("checkTail", () => {
  async function tail(src: Source, id: number, slug: string, signal = new AbortController().signal, tocCache: TocCache = new Map()) {
    const events: DownloadEvent[] = [];
    const ctx: SourceCtx = { http, signal, priority: "background" };
    c!.lib.db.run("UPDATE stories SET check_wanted = 2 WHERE id = ?", id);
    await drive(checkTail(c!.lib, src, { storyId: id, slug, sourceUrl: "https://example.test/a" }, ctx, { signal, onEvent: (e) => events.push(e), tocCache }));
    return events;
  }

  test("nothing new: page 1 and the last page only, plus one locked chapter", async () => {
    const { src, id, slug } = await setup({ pages: 5 });
    clock = 9000;
    const events = await tail(src, id, slug);
    expect(src.order).toEqual(["toc:1", "toc:5", "ch:7"]);
    expect(story(id).check_wanted).toBe(0);
    expect(story(id).checked_at).toBe(9000);
    expect(done(events)).toMatchObject({ added: 0, retitled: 0, gone: 0, back: 0 });
  });

  test("new chapters over three pages: walks back to the first page with a known chapter", async () => {
    const { src, id, slug } = await setup({ pages: 5 });
    src.chapterFn = async () => ({ kind: "ok", text: LONG });
    src.entries = entriesTo(28);
    const events = await tail(src, id, slug);
    expect(src.order.filter((x) => x.startsWith("toc"))).toEqual(["toc:1", "toc:7", "toc:6", "toc:5"]);
    expect(done(events)).toMatchObject({ added: 8 });
    const r = rows(id);
    expect(r).toHaveLength(28);
    expect(r.slice(20).every((x) => x.f === null && x.n === 1)).toBe(true);
    expect(c!.lib.db.all("SELECT source_url AS u FROM chapters WHERE story_id = ? ORDER BY position", id).map((x) => x.u)).toEqual(entriesTo(28).map((x) => x.url));
  });

  test("no known chapter in 5 pages: turns into a full check without reading those pages again", async () => {
    const { src, id, slug } = await setup();
    src.entries = Array.from({ length: 40 }, (_, i) => ({ url: chUrl(100 + i), title: `X${i}`, index: i + 1 }));
    await tail(src, id, slug);
    const toc = src.order.filter((x) => x.startsWith("toc"));
    expect(toc.slice().sort()).toEqual(Array.from({ length: 10 }, (_, i) => `toc:${i + 1}`).sort());
    expect(story(id).fetch_error).toMatch(/Mục lục/);
  });

  test("a one-page toc is applied as a full check", async () => {
    const { src, id, slug } = await setup({ pages: 1 });
    src.entries = entriesTo(3);
    await tail(src, id, slug);
    const g = c!.lib.db.all("SELECT gone_at AS g FROM chapters WHERE story_id = ? ORDER BY position", id).map((x) => x.g != null);
    expect(g).toEqual([false, false, false, true]);
    expect(story(id).check_wanted).toBe(0);
  });

  test("never marks gone, renames or reorders", async () => {
    const { src, id, slug } = await setup({ pages: 5 });
    const before = c!.lib.db.all("SELECT id, position, title FROM chapters WHERE story_id = ? ORDER BY position", id);
    src.entries = entriesTo(22).slice(4).map((x) => ({ ...x, title: "Đổi" }));
    const events = await tail(src, id, slug);
    expect(done(events)).toMatchObject({ added: 2, retitled: 0, gone: 0, back: 0 });
    expect(c!.lib.db.all("SELECT id, position, title FROM chapters WHERE story_id = ? AND position <= 20 ORDER BY position", id)).toEqual(before);
    expect(c!.lib.db.get("SELECT COUNT(*) AS n FROM chapters WHERE story_id = ? AND gone_at IS NOT NULL", id)!.n).toBe(0);
  });

  test("a duplicate url in the tail falls back to a full check", async () => {
    const { src, id, slug } = await setup({ pages: 5 });
    src.entries = [...entriesTo(23), { url: chUrl(21), title: "dup", index: 24 }];
    await tail(src, id, slug);
    expect(story(id).fetch_error).toMatch(/Mục lục/);
    expect(rows(id)).toHaveLength(20);
  });

  test("the first locked chapter opened: goes on with the wall until 5 locked in a row", async () => {
    const { src, id, slug } = await setup({ pages: 5 });
    src.chapterFn = async (n) => (n <= 9 ? { kind: "ok", text: LONG } : { kind: "locked" });
    const events = await tail(src, id, slug);
    expect(src.calls.chapter).toEqual([7, 8, 9, 10, 11, 12, 13, 14]);
    expect(done(events)).toMatchObject({ unlocked: 3 });
  });

  test("auto_audio queues at most 50 chapters", async () => {
    const { id } = await setup({ pages: 3, autoAudio: true });
    const r = await c!.lib.applyTail(id, entriesTo(72).slice(8));
    expect(r).toEqual({ added: 60, skippedAudio: 10 });
    expect(c!.lib.db.get("SELECT COUNT(*) AS n FROM chapters WHERE story_id = ? AND auto_audio = 1", id)!.n).toBe(50);
  });

  test("a tail check that falls back to a full check runs it once", async () => {
    const { src, id } = await setup();
    src.entries = [...entriesTo(12), ...Array.from({ length: 30 }, (_, i) => ({ url: chUrl(100 + i), title: `X${i}`, index: 13 + i }))];
    c!.lib.db.run("UPDATE stories SET check_wanted = 2 WHERE id = ?", id);
    src.calls.toc = 0;
    const events = await runAll(src);
    expect(events.filter((e) => e.type === "check-done")).toHaveLength(1);
    expect(src.calls.toc).toBe(2); // the tail's openToc, then the full check's (its pages come from the cache)
    expect(src.order.filter((x) => x.startsWith("toc")).filter((x) => x !== "toc:1").sort()).toEqual(Array.from({ length: 10 }, (_, i) => `toc:${i + 2}`).sort());
    expect(story(id).check_wanted).toBe(0);
    expect(rows(id)).toHaveLength(42);
  });

  test("a full check asked during a daily check replaces it", async () => {
    const { src, id } = await setup({ pages: 5 });
    let asked = false;
    src.chapterFn = async (n) => {
      if (n === 7 && !asked) {
        asked = true; // "Kiểm tra chương mới" pressed while the daily check opens the wall
        c!.lib.db.run("UPDATE stories SET check_wanted = 1 WHERE id = ?", id);
      }
      return { kind: "locked" };
    };
    c!.lib.db.run("UPDATE stories SET check_wanted = 2 WHERE id = ?", id);
    const events = await runAll(src);
    expect(events.filter((e) => e.type === "check-done")).toHaveLength(1);
    expect(story(id).check_wanted).toBe(0);
  });

  test("a toc that grows while the tail is read: only the pages counted at the start are used", async () => {
    const { src, id, slug } = await setup({ pages: 5 });
    const open = src.openToc.bind(src);
    src.openToc = async (u, ctx) => {
      const r = await open(u, ctx);
      let pages = r.pages;
      return {
        get pages() {
          return pages;
        },
        read: async (p, x) => {
          const page = await r.read(p, x);
          if (p === 5) pages = 6; // the source shows one more page after the last one was read
          return page;
        },
      };
    };
    const events = await tail(src, id, slug);
    expect(done(events)).toMatchObject({ added: 0 });
    expect(story(id).check_wanted).toBe(0);
  });

  test("a limit on the last page keeps check_wanted = 2 and stops the source", async () => {
    const { src, id } = await setup({ pages: 5 });
    src.tocFn = (p) => {
      if (p === 5) throw new SourceLimited("Fake", null);
    };
    c!.lib.db.run("UPDATE stories SET check_wanted = 2 WHERE id = ?", id);
    await runAll(src);
    expect(story(id).check_wanted).toBe(2);
    expect(c!.lib.sourceStops()).toMatchObject([{ kind: "limited" }]);
  });
});
