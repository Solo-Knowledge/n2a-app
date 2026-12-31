// Stories saved from a source and their chapters without text (spec phase 6a, 4.4, 4.5, 4.8).
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { SourceHttp } from "../sources/http";
import { unusedClient } from "../sources/test-http";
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
  ({ http: { getBytes } as unknown as SourceHttp, priority: "interactive" });

const entries = (...ns: number[]): TocEntry[] => ns.map((n) => ({ url: `https://example.test/c/${n}`, title: `Hồi ${n}`, index: n }));

async function sourcedStory(ctx: Ctx) {
  const r = await saveFromSource(ctx.lib, source(), URL1, ctxWith(async () => { throw new Error("no cover"); }));
  return { ...r, id: ctx.lib.storyRow(r.slug).id as number };
}

describe("saveFromSource", () => {
  test("saving a story just viewed makes no request, cover included", async () => {
    c = await makeLibrary();
    let storyCalls = 0;
    let coverCalls = 0;
    const src = { ...source(), story: async () => { storyCalls++; return info; } } as unknown as Source;
    const bytes = await webp();
    const ctx = ctxWith(async () => { coverCalls++; throw new Error("no request"); });
    const r = await saveFromSource(c.lib, src, URL1, ctx, { info: { ...info, name: "Tên đã xem" }, cover: bytes });
    expect(r).toMatchObject({ created: true, warnings: [] });
    expect(storyCalls + coverCalls).toBe(0);
    const row = c.lib.storyRow(r.slug);
    expect(row.name).toBe("Tên đã xem");
    expect(row.thumbnail_file).toMatch(/\.png$/);
  });

  test("saving works while the source is stopped: the story waits with its toc not read and the stop stays", async () => {
    c = await makeLibrary();
    c.lib.setSourceStop("fake-src", { kind: "network", message: "Mạng lỗi.", retryAt: null });
    const r = await saveFromSource(c.lib, source(), URL1, ctxWith(async () => { throw new Error("x"); }));
    expect(r.created).toBe(true);
    expect(c.lib.storyRow(r.slug)).toMatchObject({ toc_done: 0 });
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM source_stops WHERE source = 'fake-src'")!.n).toBe(1);
  });

  test("without a viewed story it reads the page with background priority", async () => {
    c = await makeLibrary();
    let seen: string | undefined;
    const src = { ...source(), story: async (_u: string, x: SourceCtx) => { seen = x.priority; return info; } } as unknown as Source;
    await saveFromSource(c.lib, src, URL1, ctxWith(async () => { throw new Error("x"); }));
    expect(seen).toBe("background");
  });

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

  test("retryFetchFailed puts loi-tai back to chua-tai; resumeFetch clears the story error and leaves loi-tai", async () => {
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
    expect(c.lib.chapterRow(ids[0]).fetch_state).toBe("loi-tai");
  });

  test("on a paused story, Thử lại marks the chapters as chosen so they download; otherwise they stay plain", async () => {
    c = await makeLibrary();
    const s = await sourcedStory(c);
    c.lib.appendTocEntries(s.id, entries(1, 2, 3));
    const ids = c.lib.db.all("SELECT id FROM chapters WHERE story_id = ? ORDER BY position", s.id).map((r) => r.id as number);
    for (const id of ids) c.lib.setFetchState(id, "loi-tai", "ngắn");
    c.lib.retryFetch(ids[0]);
    expect(c.lib.chapterRow(ids[0]).force_open).toBe(0);
    c.lib.markTocDone(s.id);
    c.lib.pauseStory(s.slug);
    c.lib.retryFetch(ids[1]);
    expect(c.lib.retryFetchFailed(s.slug)).toBe(1);
    expect(c.lib.db.all("SELECT force_open AS f FROM chapters WHERE story_id = ? ORDER BY position", s.id).map((r) => r.f)).toEqual([0, 1, 1]);
    expect(c.lib.sourceWork().map((w) => w.kind)).toEqual(["selected"]);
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
  test("markTocDone sets checked_at once, so a fresh story is not due at once", async () => {
    const H = 3600 * 1000;
    c = await makeLibrary({ now: () => 100 * H });
    const r = await saveFromSource(c.lib, source({ name: "m", url: "https://example.test/m" }), "https://example.test/m", ctxWith(async () => { throw new Error("x"); }));
    const id = c.lib.storyRow(r.slug).id as number;
    c.lib.markTocDone(id);
    expect(c.lib.storyById(id).checked_at).toBe(100 * H);
    c.lib.db.run("UPDATE stories SET checked_at = 5 WHERE id = ?", id);
    c.lib.markTocDone(id);
    expect(c.lib.storyById(id).checked_at).toBe(5);
  });

  test("retryLocked: the chapter is opened even after the locked streak", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    const added = await c.lib.addStory({ name: "a", sourceUrl: "https://example.test/a", source: src.id });
    await runDownloads(c.lib, { sources: [src], http: unusedClient, enabled: () => true, signal: new AbortController().signal, onEvent: () => {}, tocCache: new Map() });
    const id = c.lib.storyRow(added.slug).id as number;
    const wall = c.lib.lockWall(id);
    expect(wall.length).toBeGreaterThan(LOCKED_STREAK);
    const last = wall[wall.length - 1];
    src.calls.chapter.length = 0;
    src.chapterFn = async () => ({ kind: "ok", text: LONG });
    c.lib.retryLocked(last.id);
    expect(c.lib.chapterRow(last.id)).toMatchObject({ fetch_state: "chua-tai", force_open: 1 });
    await runDownloads(c.lib, { sources: [src], http: unusedClient, enabled: () => true, signal: new AbortController().signal, onEvent: () => {}, tocCache: new Map() });
    expect(src.calls.chapter).toEqual([12]);
    expect(c.lib.chapterRow(last.id)).toMatchObject({ fetch_state: null, force_open: 0 });
  });

  test("restoreRemoved: the deleted chapter comes back at its source place after the check", async () => {
    c = await makeLibrary();
    const src = fakeSource();
    const added = await c.lib.addStory({ name: "a", sourceUrl: "https://example.test/a", source: src.id });
    const run = () => runDownloads(c!.lib, { sources: [src], http: unusedClient, enabled: () => true, signal: new AbortController().signal, onEvent: () => {}, tocCache: new Map() });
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
    expect(() => c!.lib.pauseStory(slug)).toThrow(msg);
    expect(() => c!.lib.setSourceOptions(slug, { autoCheck: false })).toThrow(msg);
    expect(() => c!.lib.markNewSeen(slug)).toThrow(msg);
    expect(() => c!.lib.restoreRemoved(slug)).toThrow(msg);
    expect(() => c!.lib.requestCheck(slug)).toThrow(InputError);
  });
});

describe("source control (schema 17)", () => {
  const H = 3600 * 1000;
  const noCover = ctxWith(async () => { throw new Error("x"); });
  const mk = async (ctx: Ctx, name: string, n = 2, sourceId = "fake-src") => {
    const url = `https://example.test/${name}`;
    const r = await saveFromSource(ctx.lib, source({ name, url }), url, noCover);
    const id = ctx.lib.storyRow(r.slug).id as number;
    ctx.lib.appendTocEntries(id, entries(...Array.from({ length: n }, (_, i) => i + 1)));
    ctx.lib.markTocDone(id);
    if (sourceId !== "fake-src") ctx.lib.db.run("UPDATE stories SET source = ? WHERE id = ?", sourceId, id);
    // by default nothing is waiting: every chapter has its text
    ctx.lib.db.run("UPDATE chapters SET fetch_state = NULL WHERE story_id = ?", id);
    return { id, slug: r.slug };
  };
  const setState = (ctx: Ctx, id: number, state: string | null, err: string | null = null) =>
    ctx.lib.db.run("UPDATE chapters SET fetch_state = ?, fetch_error = ?, fetched_at = 5 WHERE id = ?", state, err, id);
  const chapterIds = (ctx: Ctx, id: number) => ctx.lib.db.all("SELECT id FROM chapters WHERE story_id = ? ORDER BY position", id).map((r) => r.id as number);
  const stop = { kind: "network" as const, message: "mạng", retryAt: null };

  test("sourceWork orders selected, check, download, tail, sync", async () => {
    c = await makeLibrary();
    const sel = await mk(c, "sel");
    const chk = await mk(c, "chk");
    const dl = await mk(c, "dl");
    const tail = await mk(c, "tail");
    const sync = await mk(c, "sync");
    c.lib.db.run("UPDATE chapters SET fetch_state = 'chua-tai', force_open = 1 WHERE story_id = ? AND position = 1", sel.id);
    c.lib.db.run("UPDATE stories SET check_wanted = 1 WHERE id = ?", chk.id);
    c.lib.db.run("UPDATE chapters SET fetch_state = 'chua-tai' WHERE story_id = ? AND position = 1", dl.id);
    c.lib.db.run("UPDATE stories SET check_wanted = 2 WHERE id = ?", tail.id);
    c.lib.db.run("UPDATE chapters SET sync_wanted = 1 WHERE story_id = ?", sync.id);
    const work = c.lib.sourceWork();
    expect(work.map((w) => w.kind)).toEqual(["selected", "check", "download", "tail", "sync"]);
    expect(work.map((w) => w.storyId)).toEqual([sel.id, chk.id, dl.id, tail.id, sync.id]);
  });

  test("sourceWork reports tocNext", async () => {
    c = await makeLibrary();
    const s = await sourcedStory(c);
    c.lib.setTocProgress(s.id, 4, 9);
    expect(c.lib.sourceWork()[0]).toMatchObject({ storyId: s.id, kind: "download", tocNext: 4 });
    expect(c.lib.storyById(s.id)).toMatchObject({ toc_next: 4, toc_pages: 9 });
    c.lib.markTocDone(s.id);
    expect(c.lib.storyById(s.id)).toMatchObject({ toc_next: null, toc_pages: 9, toc_done: 1 });
  });

  test("a paused story gives only selected and check work, and a sync requested after pausing", async () => {
    c = await makeLibrary();
    const s = await mk(c, "p", 3);
    const [a, b, d] = chapterIds(c, s.id);
    c.lib.db.run("UPDATE chapters SET fetch_state = 'chua-tai' WHERE id = ?", b);
    c.lib.db.run("UPDATE chapters SET fetch_state = 'chua-tai', force_open = 1 WHERE id = ?", d);
    c.lib.db.run("UPDATE stories SET check_wanted = 2 WHERE id = ?", s.id);
    c.lib.pauseStory(s.slug);
    expect(c.lib.sourceWork().map((w) => w.kind)).toEqual([]); // pause dropped the force_open mark and the check
    expect(c.lib.storyById(s.id)).toMatchObject({ paused: 1, check_wanted: 0 });
    expect(c.lib.chapterRow(d)).toMatchObject({ fetch_state: "chua-tai", force_open: 0 });
    await c.lib.selectForDownload(s.slug, [d]);
    c.lib.requestCheck(s.slug);
    c.lib.db.run("UPDATE chapters SET fetch_state = NULL, sync_wanted = 1 WHERE id = ?", a);
    expect(c.lib.sourceWork().map((w) => w.kind)).toEqual(["selected", "check", "sync"]);
  });

  test("a stopped source gives no work, another source does; a story with fetch_error gives none", async () => {
    c = await makeLibrary();
    const a = await mk(c, "a", 1);
    const b = await mk(c, "b", 1, "other");
    const e = await mk(c, "e", 1);
    for (const s of [a, b, e]) c.lib.db.run("UPDATE chapters SET fetch_state = 'chua-tai' WHERE story_id = ?", s.id);
    c.lib.setStoryFetchError(e.id, "lỗi");
    expect(c.lib.sourceWork().map((w) => w.storyId)).toEqual([a.id, b.id]);
    c.lib.setSourceStop("fake-src", stop);
    expect(c.lib.sourceWork().map((w) => w.storyId)).toEqual([b.id]);
    c.lib.clearSourceStop("fake-src");
    expect(c.lib.sourceWork().map((w) => w.storyId)).toEqual([a.id, b.id]);
  });

  test("source stops are stored with the number of waiting checks", async () => {
    c = await makeLibrary({ now: () => 77 });
    const a = await mk(c, "a");
    await mk(c, "b");
    c.lib.db.run("UPDATE stories SET check_wanted = 2 WHERE id = ?", a.id);
    c.lib.setSourceStop("fake-src", { kind: "limited", message: "429", retryAt: 5000 });
    c.lib.setSourceStop("fake-src", { kind: "limited", message: "429 nữa", retryAt: 6000 });
    expect(c.lib.sourceStops()).toEqual([{ source: "fake-src", kind: "limited", message: "429 nữa", retryAt: 6000, waitingChecks: 1 }]);
    expect((await c!.lib.showStory(a.slug)).sourceStop).toEqual({ kind: "limited", message: "429 nữa", retryAt: 6000 });
  });

  test("pauseStory keeps chua-tai chapters and drops requests", async () => {
    c = await makeLibrary();
    const s = await mk(c, "p", 3);
    const [a, b] = chapterIds(c, s.id);
    c.lib.db.run("UPDATE chapters SET fetch_state = 'chua-tai', force_open = 1 WHERE id = ?", a);
    c.lib.db.run("UPDATE chapters SET sync_wanted = 1 WHERE id = ?", b);
    c.lib.db.run("UPDATE stories SET check_wanted = 1 WHERE id = ?", s.id);
    c.lib.pauseStory(s.slug);
    expect(c.lib.storyById(s.id)).toMatchObject({ paused: 1, check_wanted: 0 });
    expect(c.lib.chapterRow(a)).toMatchObject({ fetch_state: "chua-tai", force_open: 0 });
    expect(c.lib.chapterRow(b).sync_wanted).toBe(0);
  });

  test("resumeFetch clears only this story's pause and error, and the stop of its source; loi-tai stays", async () => {
    c = await makeLibrary();
    const a = await mk(c, "a");
    const b = await mk(c, "b");
    const other = await mk(c, "o", 1, "other");
    for (const s of [a, b]) c.lib.pauseStory(s.slug);
    c.lib.setStoryFetchError(a.id, "lỗi");
    c.lib.setStoryFetchError(b.id, "lỗi b");
    const [ch] = chapterIds(c, a.id);
    setState(c, ch, "loi-tai", "ngắn");
    c.lib.setSourceStop("fake-src", stop);
    c.lib.setSourceStop("other", stop);
    c.lib.resumeFetch(a.slug);
    expect(c.lib.storyById(a.id)).toMatchObject({ paused: 0, fetch_error: null });
    expect(c.lib.storyById(b.id)).toMatchObject({ paused: 1, fetch_error: "lỗi b" });
    expect(c.lib.chapterRow(ch).fetch_state).toBe("loi-tai");
    expect(c.lib.sourceStops().map((x) => x.source)).toEqual(["other"]);
    expect(c.lib.storyById(other.id).paused).toBe(0);
  });

  test("selectForDownload takes chua-tai, loi-tai and bi-khoa, skips chapters with text, from a file, gone, or of another story", async () => {
    c = await makeLibrary();
    const s = await mk(c, "s", 7);
    const o = await mk(c, "o", 1);
    const ids = chapterIds(c, s.id);
    c.lib.db.run("UPDATE chapters SET fetch_state = 'chua-tai' WHERE id = ?", ids[0]);
    setState(c, ids[1], "loi-tai", "ngắn");
    setState(c, ids[2], "bi-khoa");
    // ids[3] has text; ids[4] is from a file; ids[5] is gone
    c.lib.db.run("UPDATE chapters SET source_url = NULL, fetch_state = 'chua-tai' WHERE id = ?", ids[4]);
    c.lib.db.run("UPDATE chapters SET fetch_state = 'chua-tai', gone_at = 1 WHERE id = ?", ids[5]);
    const foreign = chapterIds(c, o.id)[0];
    c.lib.db.run("UPDATE chapters SET fetch_state = 'chua-tai' WHERE id = ?", foreign);
    const r = c.lib.selectForDownload(s.slug, [ids[0], ids[1], ids[2], ids[3], ids[4], ids[5], foreign]);
    expect(r).toEqual({ queued: 3, skipped: 4 });
    for (const id of ids.slice(0, 3)) expect(c.lib.chapterRow(id)).toMatchObject({ fetch_state: "chua-tai", fetch_error: null, force_open: 1 });
    for (const id of [ids[3], ids[4], ids[5], foreign]) expect(c.lib.chapterRow(id).force_open).toBe(0);
    expect((await c!.lib.showStory(s.slug)).selectedPending).toBe(3);
  });

  test.each([
    ["selectForDownload", (l: Ctx["lib"], slug: string, ids: number[]) => l.selectForDownload(slug, ids)],
    ["requestCheck", (l: Ctx["lib"], slug: string) => l.requestCheck(slug)],
    ["requestSync", (l: Ctx["lib"], slug: string) => l.requestSync(slug)],
    ["retryFetch", (l: Ctx["lib"], _s: string, ids: number[]) => l.retryFetch(ids[0])],
    ["retryFetchFailed", (l: Ctx["lib"], slug: string) => l.retryFetchFailed(slug)],
    ["retryLocked", (l: Ctx["lib"], _s: string, ids: number[]) => l.retryLocked(ids[0])],
    ["restoreRemoved", (l: Ctx["lib"], slug: string) => l.restoreRemoved(slug)],
  ] as const)("%s reopens the story and its source", async (_name, act) => {
    c = await makeLibrary();
    const s = await mk(c, "s", 2);
    const ids = chapterIds(c, s.id);
    setState(c, ids[0], "loi-tai", "x");
    c.lib.db.run("UPDATE chapters SET fetch_state = 'bi-khoa' WHERE id = ?", ids[1]);
    if (_name === "retryLocked") ids.reverse();
    c.lib.setStoryFetchError(s.id, "lỗi");
    c.lib.setSourceStop("fake-src", stop);
    act(c.lib, s.slug, ids);
    expect(c.lib.storyById(s.id).fetch_error).toBeNull();
    expect(c.lib.sourceStops()).toEqual([]);
  });

  test("requestCheck over a waiting tail check makes it a full one", async () => {
    c = await makeLibrary();
    const s = await mk(c, "s");
    c.lib.db.run("UPDATE stories SET check_wanted = 2 WHERE id = ?", s.id);
    c.lib.requestCheck(s.slug);
    expect(c.lib.storyById(s.id).check_wanted).toBe(1);
  });

  describe("queueDailyChecks", () => {
    const day = (d: number, h = 9) => new Date(2026, 11, d, h, 0, 0);
    const midnight = (d: number) => new Date(2026, 11, d).getTime();

    test("runs once a day", async () => {
      c = await makeLibrary();
      const a = await mk(c, "a");
      const b = await mk(c, "b");
      c.lib.db.run("UPDATE stories SET checked_at = ? WHERE id IN (?, ?)", midnight(10) - H, a.id, b.id);
      expect(c.lib.queueDailyChecks(day(10), () => true)).toBe(2);
      expect([a, b].map((s) => c!.lib.storyById(s.id).check_wanted)).toEqual([2, 2]);
      c.lib.db.run("UPDATE stories SET check_wanted = 0, checked_at = ? WHERE id IN (?, ?)", midnight(10) - H, a.id, b.id);
      expect(c.lib.queueDailyChecks(day(10, 20), () => true)).toBe(0);
      expect(c.lib.db.get("SELECT daily_check FROM settings")).toEqual({ daily_check: "2026-12-10" });
      expect(c.lib.queueDailyChecks(day(11), () => true)).toBe(2);
    });

    test("skips stopped, auto_check off, toc not done, errored, checked today and disabled-source stories; keeps check_wanted 1", async () => {
      c = await makeLibrary();
      const ok = await mk(c, "ok");
      const paused = await mk(c, "paused");
      const manual = await mk(c, "manual");
      const noToc = await mk(c, "notoc");
      const err = await mk(c, "err");
      const today = await mk(c, "today");
      const off = await mk(c, "off", 2, "off-src");
      const wanted = await mk(c, "wanted");
      const old = midnight(10) - H;
      for (const s of [ok, paused, manual, noToc, err, off, wanted]) c.lib.db.run("UPDATE stories SET checked_at = ? WHERE id = ?", old, s.id);
      c.lib.db.run("UPDATE stories SET checked_at = ? WHERE id = ?", midnight(10) + H, today.id);
      c.lib.pauseStory(paused.slug);
      c.lib.db.run("UPDATE stories SET auto_check = 0 WHERE id = ?", manual.id);
      c.lib.db.run("UPDATE stories SET toc_done = 0 WHERE id = ?", noToc.id);
      c.lib.setStoryFetchError(err.id, "lỗi");
      c.lib.db.run("UPDATE stories SET check_wanted = 1 WHERE id = ?", wanted.id);
      expect(c.lib.queueDailyChecks(day(10), (id) => id === "fake-src")).toBe(1);
      const flags = [ok, paused, manual, noToc, err, today, off, wanted].map((s) => c!.lib.storyById(s.id).check_wanted);
      expect(flags).toEqual([2, 0, 0, 0, 0, 0, 0, 1]);
    });

    test("clears only network and broken stops; limited, refused, proxy and layout stay, even with retryAt past", async () => {
      c = await makeLibrary();
      const now = day(10);
      c.lib.setSourceStop("net", { kind: "network", message: "m", retryAt: null });
      c.lib.setSourceStop("broken", { kind: "broken", message: "m", retryAt: null });
      c.lib.setSourceStop("lim-past", { kind: "limited", message: "m", retryAt: now.getTime() - 1 });
      c.lib.setSourceStop("lim-none", { kind: "limited", message: "m", retryAt: null });
      c.lib.setSourceStop("lim-ahead", { kind: "limited", message: "m", retryAt: now.getTime() + H });
      c.lib.setSourceStop("ref", { kind: "refused", message: "m", retryAt: null });
      c.lib.setSourceStop("proxy", { kind: "proxy", message: "m", retryAt: now.getTime() - 1 });
      c.lib.setSourceStop("lay", { kind: "layout", message: "m", retryAt: null });
      c.lib.queueDailyChecks(now, () => true);
      expect(c.lib.sourceStops().map((x) => x.source).sort()).toEqual(["lay", "lim-ahead", "lim-none", "lim-past", "proxy", "ref"]);
    });
  });
});
