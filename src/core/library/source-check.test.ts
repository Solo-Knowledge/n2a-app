// checkStory (spec phase 6b): toc check, new chapters, the lock wall, abort, deleted story.
import { afterEach, describe, expect, test } from "vitest";
import { SourceRefused, SourceTransient } from "../sources/errors";
import type { PoliteClient } from "../sources/http";
import type { Source, SourceCtx, TocEntry } from "../sources/types";
import { type DownloadEvent, runDownloads } from "./downloads";
import { chUrl, fakeSource, LONG } from "./fake-source";
import { AUTO_AUDIO_CAP } from "./source-sync";
import { checkStory, type CheckSummary } from "./source-check";
import { type Ctx, makeLibrary } from "./test-helpers";

let c: Ctx | undefined;
afterEach(async () => {
  await c?.cleanup();
  c = undefined;
});

const http = {} as PoliteClient;
const entriesTo = (n: number): TocEntry[] => Array.from({ length: n }, (_, i) => ({ url: chUrl(i + 1), title: `Hồi ${i + 1}`, index: i + 1 }));

/** A story saved and fully downloaded with runDownloads (12 chapters by default: 1-6 open, the rest locked). */
async function setup(o: { pages?: number; autoAudio?: boolean; open?: boolean } = {}) {
  c = await makeLibrary({ now: () => 1000 });
  const src = fakeSource();
  if (o.pages) src.pages = o.pages;
  if (o.open) src.chapterFn = async () => ({ kind: "ok", text: LONG });
  const added = await c.lib.addStory({ name: "a", sourceUrl: "https://example.test/a", source: src.id });
  const id = c.lib.storyRow(added.slug).id as number;
  await runDownloads(c.lib, { sources: [src], http, enabled: () => true, signal: new AbortController().signal, onEvent: () => {} });
  if (o.autoAudio) c.lib.db.run("UPDATE stories SET auto_audio = 1 WHERE id = ?", id);
  src.calls.chapter.length = 0;
  src.order.length = 0;
  return { src, id, slug: added.slug };
}
async function check(src: Source, id: number, slug: string, signal = new AbortController().signal) {
  const events: DownloadEvent[] = [];
  const ctx: SourceCtx = { http, signal, priority: "background" };
  c!.lib.db.run("UPDATE stories SET check_wanted = 1 WHERE id = ?", id);
  await checkStory(c!.lib, src, { storyId: id, slug, sourceUrl: "https://example.test/a" }, ctx, { signal, onEvent: (e) => events.push(e) });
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
    await runDownloads(c!.lib, { sources: [src], http, enabled: () => true, signal: new AbortController().signal, onEvent: () => {} });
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

  test("a transient toc error writes check_error and checked_at, clears check_wanted, and leaves fetch_error null", async () => {
    const { src, id, slug } = await setup();
    c!.lib.db.run("UPDATE stories SET checked_at = NULL WHERE id = ?", id);
    src.tocFn = () => {
      throw new SourceTransient("Fake", "mạng đứt");
    };
    const events = await check(src, id, slug);
    const s = story(id);
    expect(s.check_error).toMatch(/Fake|mạng/);
    expect(s.checked_at).toBe(1000);
    expect(s.check_wanted).toBe(0);
    expect(s.fetch_error).toBeNull();
    expect(events.some((e) => e.type === "check-error")).toBe(true);
  });

  test("SourceRefused while opening the lock wall stops the story with fetch_error", async () => {
    const { src, id, slug } = await setup();
    src.chapterFn = async () => {
      throw new SourceRefused("Fake", "403");
    };
    const events = await check(src, id, slug);
    expect(story(id).fetch_error).toMatch(/từ chối/);
    expect(events.some((e) => e.type === "story-error")).toBe(true);
    expect(events.some((e) => e.type === "check-done")).toBe(false);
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
