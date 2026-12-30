// Stories saved from a source and their chapters without text (spec phase 6a, 4.4, 4.5, 4.8).
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { PoliteClient } from "../sources/http";
import type { Source, SourceCtx, StoryInfo, TocEntry } from "../sources/types";
import { LOCKED_STREAK } from "./chapter-fetch";
import { runDownloads, saveFromSource } from "./downloads";
import { fakeSource, LONG } from "./fake-source";
import { InputError } from "./errors";
import { chapterText, type Ctx, getTools, makeLibrary, textFile } from "./test-helpers";

let c: Ctx | undefined;
afterEach(async () => {
  await c?.cleanup();
  c = undefined;
});

const URL1 = "https://example.test/truyen/kiem-lai";
const info: StoryInfo = { url: URL1, name: "Kiếm Lai", description: "Mô tả giả.", cover: "https://example.test/c.webp", genres: [], chapters: 3, chaptersApprox: false };
const source = (o: Partial<StoryInfo> = {}): Source =>
  ({ id: "fake-src", name: "Fake", home: "https://example.test", owns: () => true, story: async () => ({ ...info, ...o }) }) as unknown as Source;

async function webp(): Promise<Uint8Array> {
  const ff = (await getTools()).ffmpeg;
  return new Uint8Array(execFileSync(ff, ["-v", "error", "-f", "lavfi", "-i", "color=c=red:s=32x18", "-frames:v", "1", "-c:v", "libwebp", "-f", "webp", "pipe:1"]));
}
const ctxWith = (getBytes: () => Promise<{ bytes: Uint8Array; contentType: string }>): SourceCtx =>
  ({ http: { getBytes } as unknown as PoliteClient, priority: "interactive" });

const entries = (...ns: number[]): TocEntry[] => ns.map((n) => ({ url: `https://example.test/c/${n}`, title: `Hồi ${n}`, index: n }));

async function sourcedStory(ctx: Ctx) {
  const r = await saveFromSource(ctx.lib, source(), URL1, ctxWith(async () => { throw new Error("no cover"); }));
  return { ...r, id: ctx.lib.storyRow(r.slug).id as number };
}

describe("saveFromSource", () => {
  test("creates the story with source, description and a png thumbnail, and no job even with autoJob on", async () => {
    c = await makeLibrary();
    c.lib.setSettings({ autoJob: true });
    const bytes = await webp();
    const r = await saveFromSource(c.lib, source(), URL1, ctxWith(async () => ({ bytes, contentType: "image/webp" })));
    expect(r).toMatchObject({ slug: "kiem-lai", created: true, warnings: [] });
    const row = c.lib.storyRow(r.slug);
    expect(row).toMatchObject({ source: "fake-src", source_url: URL1, description: "Mô tả giả.", toc_done: 0, thumbnail_auto: 0 });
    expect(row.thumbnail_file).toMatch(/\.png$/);
    expect(existsSync(`${c.lib.storyDir(r.slug)}/${row.thumbnail_file}`)).toBe(true);
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM jobs")!.n).toBe(0);
  });

  test("appending toc entries never makes a job with autoJob on", async () => {
    c = await makeLibrary();
    c.lib.setSettings({ autoJob: true });
    const s = await sourcedStory(c);
    c.lib.appendTocEntries(s.id, entries(1, 2));
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM jobs")!.n).toBe(0);
  });

  test("saving the same url twice returns the same slug with created false", async () => {
    c = await makeLibrary();
    const a = await sourcedStory(c);
    const b = await sourcedStory(c);
    expect(b.slug).toBe(a.slug);
    expect(b.created).toBe(false);
    expect(c.lib.findSourced("fake-src", URL1)).toEqual({ slug: a.slug });
    expect(c.lib.findSourced("fake-src", "https://example.test/other")).toBeNull();
  });

  test("a cover that fails to download falls back to the generated thumbnail with a warning", async () => {
    c = await makeLibrary();
    const r = await sourcedStory(c);
    expect(r.created).toBe(true);
    expect(r.warnings).toHaveLength(1);
    expect(c.lib.storyRow(r.slug).thumbnail_auto).toBe(1);
  });

  test("a story with no cover url gets the generated thumbnail without a warning", async () => {
    c = await makeLibrary();
    const r = await saveFromSource(c.lib, source({ cover: undefined }), URL1, ctxWith(async () => { throw new Error("x"); }));
    expect(r.warnings).toEqual([]);
    expect(c.lib.storyRow(r.slug).thumbnail_auto).toBe(1);
  });
});

describe("chapters from a source", () => {
  test("appendTocEntries appends in source order and skips urls already there", async () => {
    c = await makeLibrary();
    const s = await sourcedStory(c);
    expect(c.lib.appendTocEntries(s.id, entries(1, 2, 3))).toBe(3);
    expect(c.lib.appendTocEntries(s.id, [...entries(2, 3, 4, 5), { url: "https://example.test/c/6", title: "", index: 6 }])).toBe(3);
    const rows = c.lib.db.all("SELECT * FROM chapters WHERE story_id = ? ORDER BY position", s.id);
    expect(rows.map((r) => r.position)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(rows.map((r) => r.title)).toEqual(["Hồi 1", "Hồi 2", "Hồi 3", "Hồi 4", "Hồi 5", "Chương 6"]);
    expect(rows.every((r) => r.fetch_state === "chua-tai" && r.text_hash === "")).toBe(true);
  });

  test("storeFetchedText writes text/<id>.txt and clears fetch_state; after deleteStory it returns false and writes nothing", async () => {
    c = await makeLibrary();
    const s = await sourcedStory(c);
    c.lib.appendTocEntries(s.id, entries(1, 2));
    const [a, b] = c.lib.db.all("SELECT id FROM chapters WHERE story_id = ? ORDER BY position", s.id).map((r) => r.id as number);
    c.lib.setFetchState(a, "loi-tai", "x");
    expect(await c.lib.storeFetchedText(a, "Nội dung chương một.")).toBe(true);
    expect(readFileSync(c.lib.textPath(s.slug, a), "utf8")).toBe("Nội dung chương một.");
    const row = c.lib.chapterRow(a);
    expect(row).toMatchObject({ fetch_state: null, fetch_error: null });
    expect(row.text_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.fetched_at).not.toBeNull();
    await c.lib.deleteStory(s.slug);
    expect(await c.lib.storeFetchedText(b, "Nội dung.")).toBe(false);
    expect(existsSync(c.lib.storyDir(s.slug))).toBe(false);
    expect(await c.lib.storeFetchedText(99999, "x")).toBe(false);
  });

  test("storeFetchedText never overwrites a chapter that already has text", async () => {
    c = await makeLibrary();
    const s = await sourcedStory(c);
    c.lib.appendTocEntries(s.id, entries(1));
    const [a] = c.lib.db.all("SELECT id FROM chapters WHERE story_id = ?", s.id).map((r) => r.id as number);
    expect(await c.lib.storeFetchedText(a, "Nội dung của người dùng.")).toBe(true);
    expect(await c.lib.storeFetchedText(a, "Bản tải muộn.")).toBe(false);
    expect(readFileSync(c.lib.textPath(s.slug, a), "utf8")).toBe("Nội dung của người dùng.");
    expect(readdirSync(join(c.lib.storyDir(s.slug), "text")).filter((f) => f.startsWith(".new-"))).toEqual([]);
  });

  test("markRestLocked marks only chua-tai chapters after the position, with fetched_at null", async () => {
    c = await makeLibrary();
    const s = await sourcedStory(c);
    c.lib.appendTocEntries(s.id, entries(1, 2, 3, 4, 5));
    const ids = c.lib.db.all("SELECT id FROM chapters WHERE story_id = ? ORDER BY position", s.id).map((r) => r.id as number);
    c.lib.setFetchState(ids[3], "loi-tai", "x");
    expect(c.lib.markRestLocked(s.id, 2)).toBe(2);
    const st = c.lib.db.all("SELECT fetch_state AS f, fetched_at AS t FROM chapters WHERE story_id = ? ORDER BY position", s.id);
    expect(st.map((r) => r.f)).toEqual(["chua-tai", "chua-tai", "bi-khoa", "loi-tai", "bi-khoa"]);
    expect(st[2].t).toBeNull();
  });

  test("sourceWork lists stories with toc to do or chua-tai chapters, oldest first, not those with fetch_error", async () => {
    let t = 1000;
    c = await makeLibrary({ now: () => t++ });
    const mk = async (name: string) => {
      const r = await saveFromSource(c!.lib, source({ name, url: `https://example.test/${name}` }), `https://example.test/${name}`, ctxWith(async () => { throw new Error("x"); }));
      return c!.lib.storyRow(r.slug).id as number;
    };
    const a = await mk("a");
    const b = await mk("b");
    const d = await mk("d");
    const e = await mk("e");
    await c.lib.addStory({ name: "Thường" }); // not sourced
    c.lib.markTocDone(b); // done, no chapters: nothing to do
    c.lib.markTocDone(d);
    c.lib.appendTocEntries(d, entries(1));
    c.lib.markTocDone(e);
    c.lib.appendTocEntries(e, entries(1));
    c.lib.setStoryFetchError(e, "hỏng");
    expect(c.lib.sourceWork().map((w) => [w.storyId, w.tocDone, w.source, w.sourceUrl])).toEqual([
      [a, false, "fake-src", "https://example.test/a"],
      [d, true, "fake-src", "https://example.test/d"],
    ]);
    expect(c.lib.nextPendingChapter(d)).toMatchObject({ position: 1, sourceUrl: "https://example.test/c/1" });
    expect(c.lib.nextPendingChapter(b)).toBeNull();
  });

  test("retryFetchFailed puts loi-tai back to chua-tai; resumeFetch clears the story error", async () => {
    c = await makeLibrary();
    const s = await sourcedStory(c);
    c.lib.appendTocEntries(s.id, entries(1, 2, 3));
    const ids = c.lib.db.all("SELECT id FROM chapters WHERE story_id = ? ORDER BY position", s.id).map((r) => r.id as number);
    c.lib.setFetchState(ids[0], "loi-tai", "ngắn");
    c.lib.setFetchState(ids[1], "loi-tai", "ngắn");
    c.lib.setFetchState(ids[2], "bi-khoa");
    expect(c.lib.chapterRow(ids[2]).fetched_at).not.toBeNull();
    c.lib.retryFetch(ids[0]);
    expect(c.lib.chapterRow(ids[0])).toMatchObject({ fetch_state: "chua-tai", fetch_error: null });
    expect(c.lib.retryFetchFailed(s.slug)).toBe(1);
    expect(c.lib.chapterRow(ids[1]).fetch_state).toBe("chua-tai");
    expect(c.lib.chapterRow(ids[2]).fetch_state).toBe("bi-khoa");
    c.lib.setStoryFetchError(s.id, "nguồn từ chối");
    c.lib.setFetchState(ids[0], "loi-tai", "x");
    c.lib.resumeFetch(s.slug);
    expect(c.lib.storyById(s.id).fetch_error).toBeNull();
    expect(c.lib.chapterRow(ids[0]).fetch_state).toBe("chua-tai");
  });

  test("while toc_done is 0, delete, move and add chapter are refused; after markTocDone they work", async () => {
    c = await makeLibrary();
    const s = await sourcedStory(c);
    c.lib.appendTocEntries(s.id, entries(1, 2));
    const [a] = c.lib.db.all("SELECT id FROM chapters WHERE story_id = ? ORDER BY position", s.id).map((r) => r.id as number);
    const msg = new InputError("Truyện đang tải mục lục, thử lại khi tải xong.");
    const file = await textFile(c.dir, "n.txt", chapterText(9));
    await expect(c.lib.deleteChapter(a)).rejects.toThrow(msg);
    await expect(c.lib.moveChapter(a, 2)).rejects.toThrow(msg);
    await expect(c.lib.addChapter(s.slug, { input: file })).rejects.toThrow(msg);
    c.lib.markTocDone(s.id);
    await c.lib.moveChapter(a, 2);
    await c.lib.addChapter(s.slug, { input: file });
    await c.lib.deleteChapter(a);
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM chapters WHERE story_id = ?", s.id)!.n).toBe(2);
  });

  test("setStory refuses a new sourceUrl on a sourced story but allows it on a normal story", async () => {
    c = await makeLibrary();
    const s = await sourcedStory(c);
    await expect(c.lib.setStory(s.slug, { sourceUrl: "https://x.test/" })).rejects.toThrow(new InputError("Không đổi được địa chỉ nguồn của truyện lưu từ nguồn."));
    await c.lib.setStory(s.slug, { name: "Tên khác" }); // other edits still work
    const n = await c.lib.addStory({ name: "Thường" });
    await c.lib.setStory(n.slug, { sourceUrl: "https://x.test/" });
    expect(c.lib.storyRow(n.slug).source_url).toBe("https://x.test/");
  });

  test("setFetchState leaves a chapter that has text alone", async () => {
    c = await makeLibrary();
    const s = await sourcedStory(c);
    c.lib.appendTocEntries(s.id, entries(1));
    const [a] = c.lib.db.all("SELECT id FROM chapters WHERE story_id = ?", s.id).map((r) => r.id as number);
    expect(await c.lib.storeFetchedText(a, "Nội dung chương một.")).toBe(true);
    c.lib.setFetchState(a, "loi-tai", "muộn");
    expect(c.lib.chapterRow(a)).toMatchObject({ fetch_state: null, fetch_error: null });
  });

  test("addChapter by sourceUrl on a chapter without text gives it text and clears fetch_state", async () => {
    c = await makeLibrary();
    const s = await sourcedStory(c);
    c.lib.appendTocEntries(s.id, entries(1));
    c.lib.markTocDone(s.id);
    const [a] = c.lib.db.all("SELECT id FROM chapters WHERE story_id = ?", s.id).map((r) => r.id as number);
    c.lib.setFetchState(a, "loi-tai", "x");
    const file = await textFile(c.dir, "n.txt", chapterText(1));
    await c.lib.addChapter(s.slug, { input: file, sourceUrl: "https://example.test/c/1" });
    expect(c.lib.chapterRow(a)).toMatchObject({ fetch_state: null, fetch_error: null });
  });
});

describe("phase 6b: source_hash, tombstones, gone, auto_audio", () => {
  const ids = (ctx: Ctx, sid: number) => ctx.lib.db.all("SELECT id FROM chapters WHERE story_id = ? ORDER BY position", sid).map((r) => r.id as number);

  test("storeFetchedText records source_hash", async () => {
    c = await makeLibrary();
    const s = await sourcedStory(c);
    c.lib.appendTocEntries(s.id, entries(1));
    const [a] = ids(c, s.id);
    await c.lib.storeFetchedText(a, "Nội dung.");
    const row = c.lib.chapterRow(a);
    expect(row.source_hash).toBe(row.text_hash);
    expect(row.source_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  test("updateChapter leaves source_hash, so the chapter counts as edited", async () => {
    c = await makeLibrary();
    const s = await sourcedStory(c);
    c.lib.appendTocEntries(s.id, entries(1));
    const [a] = ids(c, s.id);
    await c.lib.storeFetchedText(a, "Nội dung.");
    c.lib.markTocDone(s.id);
    await c.lib.updateChapter(a, await textFile(c.dir, "new.txt", "Đã sửa."));
    const row = c.lib.chapterRow(a);
    expect(row.text_hash).not.toBe(row.source_hash);
  });

  test("appendTocEntries records source_title", async () => {
    c = await makeLibrary();
    const s = await sourcedStory(c);
    c.lib.appendTocEntries(s.id, entries(1));
    const [a] = ids(c, s.id);
    expect(c.lib.chapterRow(a).source_title).toBe("Hồi 1");
  });

  test("deleting a sourced chapter writes a tombstone; deleting a hand-added one does not", async () => {
    c = await makeLibrary();
    const s = await sourcedStory(c);
    c.lib.appendTocEntries(s.id, entries(1));
    c.lib.markTocDone(s.id);
    const [a] = ids(c, s.id);
    await c.lib.deleteChapter(a);
    expect(c.lib.db.all("SELECT source_url FROM source_removed WHERE story_id = ?", s.id).map((r) => r.source_url)).toEqual(["https://example.test/c/1"]);
    await c.lib.addChapter(s.slug, { input: await textFile(c.dir, "h.txt", "Tay."), title: "Tay" });
    const [h] = ids(c, s.id);
    await c.lib.deleteChapter(h);
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM source_removed")!.n).toBe(1);
  });

  test("nextPendingChapter and sourceWork skip a chua-tai chapter with gone_at", async () => {
    c = await makeLibrary();
    const s = await sourcedStory(c);
    c.lib.appendTocEntries(s.id, entries(1));
    c.lib.markTocDone(s.id);
    const [a] = ids(c, s.id);
    expect(c.lib.nextPendingChapter(s.id)).not.toBeNull();
    c.lib.db.run("UPDATE chapters SET gone_at = 1 WHERE id = ?", a);
    expect(c.lib.nextPendingChapter(s.id)).toBeNull();
    expect(c.lib.sourceWork()).toEqual([]);
  });

  test("a chapter with auto_audio gets into the auto job when its text is stored, once", async () => {
    c = await makeLibrary();
    c.lib.setSettings({ autoJob: false });
    const s = await sourcedStory(c);
    c.lib.appendTocEntries(s.id, entries(1));
    const [a] = ids(c, s.id);
    c.lib.db.run("UPDATE chapters SET auto_audio = 1 WHERE id = ?", a);
    const items = () => c!.lib.db.get("SELECT COUNT(*) AS n FROM job_items ji JOIN jobs j ON j.id = ji.job_id WHERE j.kind = 'auto' AND ji.chapter_id = ?", a)!.n;
    expect(await c.lib.storeFetchedText(a, "Nội dung.")).toBe(true);
    expect(items()).toBe(1);
    expect(c.lib.chapterRow(a).auto_audio).toBe(0);
    expect(c.lib.storyById(s.id).auto_audio).toBe(0);
    expect(await c.lib.storeFetchedText(a, "Lần nữa.")).toBe(false);
    expect(items()).toBe(1);
  });

  test("chapterStatus exposes gone, conflict and isNew", async () => {
    c = await makeLibrary();
    const s = await sourcedStory(c);
    c.lib.appendTocEntries(s.id, entries(1));
    const [a] = ids(c, s.id);
    const st = () => c!.lib.chapterStatus(c!.lib.chapterRow(a), c!.lib.storyById(s.id), c!.lib.settingsRow());
    expect(st()).toMatchObject({ gone: false, conflict: false, isNew: false });
    c.lib.db.run("UPDATE chapters SET gone_at = 5, conflict_hash = 'x', is_new = 1 WHERE id = ?", a);
    expect(st()).toMatchObject({ gone: true, conflict: true, isNew: true });
  });
});

describe("applyToc", () => {
  const ids = (ctx: Ctx, sid: number) => ctx.lib.db.all("SELECT id FROM chapters WHERE story_id = ? ORDER BY position", sid).map((r) => r.id as number);
  async function three(ctx: Ctx) {
    const s = await sourcedStory(ctx);
    ctx.lib.appendTocEntries(s.id, entries(1, 2, 3));
    ctx.lib.markTocDone(s.id);
    return s;
  }

  test("applyToc adds, retitles, marks gone and reorders in one go; out/ files are renamed", async () => {
    c = await makeLibrary();
    const s = await three(c);
    const [, b] = ids(c, s.id);
    const out = await c.lib.ensureOutDir(s.slug);
    writeFileSync(join(out, "00002 - Hồi 2.mp3"), "a");
    writeFileSync(join(out, "00002 - Hồi 2.srt"), "a");
    c.lib.db.run("UPDATE chapters SET audio_file = '00002 - Hồi 2' WHERE id = ?", b);
    const toc = [entries(1)[0]!, { url: "https://example.test/c/2", title: "Hồi hai mới", index: 2 }, entries(4)[0]!];
    const r = await c.lib.applyToc(s.id, toc, "Fake");
    expect(r).toMatchObject({ added: 1, retitled: 1, gone: 1, back: 0 });
    const rows = c.lib.db.all("SELECT * FROM chapters WHERE story_id = ? ORDER BY position", s.id);
    expect(rows.map((x) => x.source_url)).toEqual(["https://example.test/c/1", "https://example.test/c/2", "https://example.test/c/3", "https://example.test/c/4"]);
    expect(rows[1]).toMatchObject({ title: "Hồi hai mới", source_title: "Hồi hai mới" });
    expect(rows[2]!.gone_at).not.toBeNull();
    expect(rows[3]).toMatchObject({ is_new: 1, fetch_state: "chua-tai", text_hash: "" });
    expect(readdirSync(out).sort()).toEqual(["00002 - Hồi hai mới.mp3", "00002 - Hồi hai mới.srt"]);
    expect(c.lib.storyById(s.id).checked_at).not.toBeNull();
  });

  test("untrusted toc writes nothing", async () => {
    c = await makeLibrary();
    const s = await three(c);
    const before = c.lib.db.all("SELECT * FROM chapters");
    const r = await c.lib.applyToc(s.id, [], "Fake");
    expect(r).toEqual({ untrusted: expect.stringMatching(/^Fake: /) });
    expect(c.lib.db.all("SELECT * FROM chapters")).toEqual(before);
  });

  test("a chapter deleted after the toc was read is not added back", async () => {
    c = await makeLibrary();
    const s = await three(c);
    const [, b] = ids(c, s.id);
    await c.lib.deleteChapter(b);
    await c.lib.applyToc(s.id, entries(1, 2, 3), "Fake");
    expect(c.lib.db.all("SELECT source_url FROM chapters WHERE story_id = ? ORDER BY position", s.id).map((r) => r.source_url)).toEqual(["https://example.test/c/1", "https://example.test/c/3"]);
  });

  test("a title renamed by the user after the toc was read is kept", async () => {
    c = await makeLibrary();
    const s = await three(c);
    const [a] = ids(c, s.id);
    await c.lib.setChapter(a, { title: "Tên của tôi" });
    const toc = entries(1, 2, 3);
    toc[0]!.title = "Hồi một mới";
    await c.lib.applyToc(s.id, toc, "Fake");
    expect(c.lib.chapterRow(a)).toMatchObject({ title: "Tên của tôi", source_title: "Hồi một mới" });
  });

  test("auto_audio: only the first 50 new chapters are flagged, skippedAudio counts the rest", async () => {
    c = await makeLibrary();
    const s = await three(c);
    c.lib.db.run("UPDATE stories SET auto_audio = 1 WHERE id = ?", s.id);
    const r = await c.lib.applyToc(s.id, entries(...Array.from({ length: 63 }, (_, i) => i + 1)), "Fake");
    expect(r).toMatchObject({ added: 60, skippedAudio: 10 });
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM chapters WHERE story_id = ? AND auto_audio = 1", s.id)!.n).toBe(50);
  });
});

describe("source story commands", () => {
  test("flagDueChecks: auto_check, 12 hours, toc_done, enabled source", async () => {
    const H = 3600 * 1000;
    const now = 100 * H;
    c = await makeLibrary({ now: () => now });
    const mk = async (name: string) => {
      const r = await saveFromSource(c!.lib, source({ name, url: `https://example.test/${name}` }), `https://example.test/${name}`, ctxWith(async () => { throw new Error("x"); }));
      const id = c!.lib.storyRow(r.slug).id as number;
      c!.lib.markTocDone(id);
      return id;
    };
    const due = await mk("due");
    const fresh = await mk("fresh");
    const off = await mk("off");
    const noToc = await mk("notoc");
    const manual = await mk("manual");
    c.lib.db.run("UPDATE stories SET checked_at = ? WHERE id = ?", now - 13 * H, due);
    c.lib.db.run("UPDATE stories SET checked_at = ? WHERE id = ?", now - 11 * H, fresh);
    c.lib.db.run("UPDATE stories SET checked_at = NULL, source = 'other' WHERE id = ?", off);
    c.lib.db.run("UPDATE stories SET checked_at = NULL, toc_done = 0 WHERE id = ?", noToc);
    c.lib.db.run("UPDATE stories SET checked_at = NULL, auto_check = 0 WHERE id = ?", manual);
    expect(c.lib.flagDueChecks(now, (id) => id === "fake-src")).toBe(1);
    const flagged = (id: number) => c!.lib.storyById(id).check_wanted;
    expect([due, fresh, off, noToc, manual].map(flagged)).toEqual([1, 0, 0, 0, 0]);
    expect(c.lib.flagDueChecks(now, () => true)).toBe(1); // only "off" is newly flagged
  });

  test("markTocDone sets checked_at once, so a fresh story is not due at once", async () => {
    const H = 3600 * 1000;
    c = await makeLibrary({ now: () => 100 * H });
    const r = await saveFromSource(c.lib, source({ name: "m", url: "https://example.test/m" }), "https://example.test/m", ctxWith(async () => { throw new Error("x"); }));
    const id = c.lib.storyRow(r.slug).id as number;
    c.lib.markTocDone(id);
    expect(c.lib.storyById(id).checked_at).toBe(100 * H);
    expect(c.lib.flagDueChecks(100 * H + 11 * H, () => true)).toBe(0); // 11 hours later: 12 hours not yet over
    c.lib.db.run("UPDATE stories SET checked_at = 5 WHERE id = ?", id);
    c.lib.markTocDone(id);
    expect(c.lib.storyById(id).checked_at).toBe(5);
  });

  test("stopSourceWork clears the flags", async () => {
    c = await makeLibrary();
    const s = await sourcedStory(c);
    c.lib.appendTocEntries(s.id, entries(1, 2));
    c.lib.markTocDone(s.id);
    for (const { id } of c.lib.db.all("SELECT id FROM chapters WHERE story_id = ?", s.id) as { id: number }[]) {
      c.lib.db.run("UPDATE chapters SET fetch_state = NULL WHERE id = ?", id);
      c.lib.db.run("UPDATE chapters SET sync_wanted = 1 WHERE id = ?", id);
    }
    c.lib.requestCheck(s.slug);
    c.lib.stopSourceWork(s.slug);
    expect(c.lib.storyById(s.id).check_wanted).toBe(0);
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM chapters WHERE sync_wanted = 1")!.n).toBe(0);
  });

  test("retryLocked: the chapter is opened even after the locked streak", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    const added = await c.lib.addStory({ name: "a", sourceUrl: "https://example.test/a", source: src.id });
    await runDownloads(c.lib, { sources: [src], http: {} as PoliteClient, enabled: () => true, signal: new AbortController().signal, onEvent: () => {} });
    const id = c.lib.storyRow(added.slug).id as number;
    const wall = c.lib.lockWall(id);
    expect(wall.length).toBeGreaterThan(LOCKED_STREAK);
    const last = wall[wall.length - 1];
    src.calls.chapter.length = 0;
    src.chapterFn = async () => ({ kind: "ok", text: LONG });
    c.lib.retryLocked(last.id);
    expect(c.lib.chapterRow(last.id)).toMatchObject({ fetch_state: "chua-tai", force_open: 1 });
    await runDownloads(c.lib, { sources: [src], http: {} as PoliteClient, enabled: () => true, signal: new AbortController().signal, onEvent: () => {} });
    expect(src.calls.chapter).toEqual([12]);
    expect(c.lib.chapterRow(last.id)).toMatchObject({ fetch_state: null, force_open: 0 });
  });

  test("restoreRemoved: the deleted chapter comes back at its source place after the check", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    const added = await c.lib.addStory({ name: "a", sourceUrl: "https://example.test/a", source: src.id });
    const run = () => runDownloads(c!.lib, { sources: [src], http: {} as PoliteClient, enabled: () => true, signal: new AbortController().signal, onEvent: () => {} });
    await run();
    const id = c.lib.storyRow(added.slug).id as number;
    const second = c.lib.db.get("SELECT id FROM chapters WHERE story_id = ? AND position = 2", id)!.id as number;
    await c.lib.deleteChapter(second);
    expect(c.lib.restoreRemoved(added.slug)).toBe(1);
    await run();
    const urls = c.lib.db.all("SELECT source_url AS u FROM chapters WHERE story_id = ? ORDER BY position", id).map((r) => r.u);
    expect(urls).toHaveLength(12);
    expect(urls[1]).toBe("https://example.test/c/2");
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM source_removed")!.n).toBe(0);
  });

  test("commands for a source story refuse a hand-made story", async () => {
    c = await makeLibrary();
    const { slug } = await c.lib.addStory({ name: "Thường" });
    const msg = "Truyện này không lấy từ nguồn.";
    expect(() => c!.lib.requestCheck(slug)).toThrow(msg);
    expect(() => c!.lib.stopSourceWork(slug)).toThrow(msg);
    expect(() => c!.lib.setSourceOptions(slug, { autoCheck: false })).toThrow(msg);
    expect(() => c!.lib.markNewSeen(slug)).toThrow(msg);
    expect(() => c!.lib.restoreRemoved(slug)).toThrow(msg);
    expect(() => c!.lib.requestCheck(slug)).toThrow(InputError);
  });
});
