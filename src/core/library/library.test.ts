import { existsSync } from "node:fs";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { probeImage } from "../media/ffmpeg";
import { InputError, NotFound } from "./errors";
import { UnknownProviderError } from "../providers/base";
import { FakeProvider } from "../providers/fake";
import { saveCustomProvider } from "../providers/config";
import { chapterText, type Ctx, FONT, getTools, makeLibrary, run, textFile } from "./test-helpers";

let c: Ctx;
beforeEach(async () => {
  c = await makeLibrary();
});
afterEach(() => c.cleanup());

async function addStory(name = "Đấu Phá Thương Khung") {
  return c.lib.addStory({ name });
}
async function addChapters(slug: string, n: number) {
  const ids: number[] = [];
  for (let i = 1; i <= n; i++) {
    const f = await textFile(c.dir, `c${i}-${Math.random()}.txt`, chapterText(i));
    ids.push((await c.lib.addChapter(slug, { input: f })).id);
  }
  return ids;
}
const stateOf = async (slug?: string) => (await c.lib.getStatus(slug)).stories.flatMap((s) => s.chapters);

describe("story, chapters, auto job, run", () => {
  test("story add makes a generated thumbnail; 3 chapters are converted by the auto job", async () => {
    const s = await addStory();
    expect(s.slug).toBe("dau-pha-thuong-khung");
    expect(s.thumbnailGenerated).toBe(true);
    const info = await probeImage(await getTools(), join(c.lib.storyDir(s.slug), s.thumbnail));
    expect(info?.codec).toBe("png");
    // the thumbnail really has dark text on a white page
    expect((await readFile(join(c.lib.storyDir(s.slug), s.thumbnail))).length).toBeGreaterThan(5000);

    const f = await textFile(c.dir, "a.txt", chapterText(1));
    const a = await c.lib.addChapter(s.slug, { input: f });
    expect(a.action).toBe("added");
    const stdin = new TextEncoder().encode(chapterText(2));
    await c.cleanup();
    c = await makeLibrary({ readStdin: async () => stdin });
    const s2 = await addStory();
    const r1 = await c.lib.addChapter(s2.slug, { input: await textFile(c.dir, "a.txt", chapterText(1)) });
    const r2 = await c.lib.addChapter(s2.slug, { input: "-" });
    const r3 = await c.lib.addChapter(s2.slug, { input: await textFile(c.dir, "c.txt", chapterText(3)) });
    expect(new Set([r1.jobId, r2.jobId, r3.jobId]).size).toBe(1);

    const { summary } = await run(c.lib);
    expect(summary).toMatchObject({ done: 3, failed: 0, jobs: 1, paused: false });
    const files = (await readdir(c.lib.outDir(s2.slug))).sort();
    expect(files).toEqual([
      "00001 - Chương 1 Khởi đầu.mp3",
      "00001 - Chương 1 Khởi đầu.srt",
      "00002 - Chương 2 Khởi đầu.mp3",
      "00002 - Chương 2 Khởi đầu.srt",
      "00003 - Chương 3 Khởi đầu.mp3",
      "00003 - Chương 3 Khởi đầu.srt",
    ]);
    expect((await stateOf()).map((x) => x.state)).toEqual(["co-audio", "co-audio", "co-audio"]);
    expect(existsSync(c.lib.workDir(r1.id))).toBe(true);
    expect((await c.lib.getJob(r1.jobId!)).status).toBe("xong");
  });

  test("a new story folder has a thumbnail and no background file", async () => {
    const s = await addStory();
    const names = await readdir(c.lib.storyDir(s.slug));
    expect(names).toContain(s.thumbnail);
    expect(names.filter((n) => n.startsWith("background"))).toEqual([]);
    expect(Object.keys(s).filter((k) => k.startsWith("background"))).toEqual([]);
    const view = await c.lib.storyView(s.slug);
    expect(Object.keys(view).filter((k) => k.startsWith("background"))).toEqual([]);
    // a new thumbnail does not bring a background file back either
    await c.lib.setStory(s.slug, { thumbnail: await makeJpeg() });
    expect((await readdir(c.lib.storyDir(s.slug))).filter((n) => n.startsWith("background"))).toEqual([]);
  });

  test("a new library keeps temp files for 48 hours", () => {
    expect(c.lib.getDefaults().workKeepHours).toBe(48);
  });

  test("setSettings validates and saves workKeepHours", () => {
    expect(c.lib.setSettings({ workKeepHours: 0 }).workKeepHours).toBe(0);
    expect(c.lib.setSettings({ workKeepHours: 720 }).workKeepHours).toBe(720);
    for (const bad of [-1, 721, 1.5, Number.NaN]) expect(() => c.lib.setSettings({ workKeepHours: bad })).toThrow(InputError);
    c.lib.setSettings({ autoJob: false });
    expect(c.lib.getDefaults()).toMatchObject({ workKeepHours: 720, autoJob: false });
  });

  test("text without anything to read is rejected", async () => {
    const s = await addStory();
    await expect(c.lib.addChapter(s.slug, { input: await textFile(c.dir, "e.txt", "...\n\n---\n") })).rejects.toBeInstanceOf(InputError);
  });

  test("auto job off: new chapters get no job", async () => {
    c.lib.setSettings({ autoJob: false });
    const s = await addStory();
    const [id] = await addChapters(s.slug, 1);
    expect((await c.lib.showChapter(id!)).inJob).toBeNull();
    expect((await run(c.lib)).summary.done).toBe(0);
  });
});

describe("chapter audio", () => {
  test("a rendered chapter is co-audio with out/00001 - <title>.mp3 and .srt", async () => {
    const s = await addStory();
    const [id] = await addChapters(s.slug, 1);
    const { events } = await run(c.lib);
    expect((await readdir(c.lib.outDir(s.slug))).sort()).toEqual(["00001 - Chương 1 Khởi đầu.mp3", "00001 - Chương 1 Khởi đầu.srt"]);
    const st = (await stateOf(s.slug))[0]!;
    expect(st).toMatchObject({ state: "co-audio", reasons: [], notes: [], audioFile: "00001 - Chương 1 Khởi đầu" });
    expect(st.durationS).toBeGreaterThan(0);
    expect(events.find((e) => e.event === "chapter-done")).toMatchObject({ chapterId: id, file: "00001 - Chương 1 Khởi đầu.mp3" });
  });

  test("changing voice or rate gives lech giong-toc-do, editing text gives noi-dung, and there is no nen reason", async () => {
    c.lib.db.run("UPDATE settings SET voice = 'fake-vi'");
    const s = await addStory();
    const ids = await addChapters(s.slug, 2);
    await run(c.lib);
    await c.lib.setStory(s.slug, { voice: "fake-en" });
    expect((await stateOf(s.slug))[0]).toMatchObject({ state: "lech", reasons: ["giong-toc-do"] });
    await c.lib.setStory(s.slug, { voice: null, rate: 1.25 });
    expect((await stateOf(s.slug))[0]).toMatchObject({ state: "lech", reasons: ["giong-toc-do"] });
    await c.lib.setStory(s.slug, { rate: null });
    expect((await stateOf(s.slug)).every((x) => x.state === "co-audio")).toBe(true);
    await c.lib.updateChapter(ids[1]!, await textFile(c.dir, "n.txt", chapterText(2, "Thêm câu mới. ")));
    expect((await stateOf(s.slug))[1]).toMatchObject({ state: "lech", reasons: ["noi-dung"] });
    // a new thumbnail has nothing to do with a chapter's audio
    await c.lib.setStory(s.slug, { thumbnail: await makeJpeg() });
    const after = await stateOf(s.slug);
    expect(after[0]).toMatchObject({ state: "co-audio", reasons: [] });
    expect(after.flatMap((x) => x.reasons)).not.toContain("nen");
  });

  test("a leftover .tmp-<id>.mp3 is put back on the next sync", async () => {
    const s = await addStory();
    const [id] = await addChapters(s.slug, 1);
    await run(c.lib);
    const out = c.lib.outDir(s.slug);
    const name = "00001 - Chương 1 Khởi đầu";
    const { rename } = await import("node:fs/promises");
    await rename(join(out, `${name}.mp3`), join(out, `.tmp-${id}.mp3`));
    const warnings = await c.lib.syncNames(c.lib.db.get("SELECT id FROM stories WHERE slug = ?", s.slug)!.id as number);
    expect(warnings).toEqual([]);
    expect((await readdir(out)).sort()).toEqual([`${name}.mp3`, `${name}.srt`]);
    expect((await stateOf(s.slug))[0]!.state).toBe("co-audio");
  });
});

describe("outdated detection", () => {
  async function ready() {
    c.lib.db.run("UPDATE settings SET voice = 'fake-vi'");
    const s = await addStory();
    const ids = await addChapters(s.slug, 3);
    await run(c.lib);
    return { s, ids };
  }

  test("content change → lech (noi-dung); run skips it; a job redoes only that chapter", async () => {
    const { s, ids } = await ready();
    const r = await c.lib.updateChapter(ids[1]!, await textFile(c.dir, "n.txt", chapterText(2, "Thêm câu mới. ")));
    expect(r.action).toBe("updated");
    const st = await stateOf(s.slug);
    expect(st[1]).toMatchObject({ state: "lech", reasons: ["noi-dung"] });
    const again = await run(c.lib);
    expect(again.provider.calls).toHaveLength(0);
    const job = c.lib.createJob({ story: s.slug, chapters: [ids[1]!] });
    expect(job.chapters).toEqual([ids[1]]);
    const second = await run(c.lib);
    expect(second.summary.done).toBe(1);
    expect((await stateOf(s.slug)).map((x) => x.state)).toEqual(["co-audio", "co-audio", "co-audio"]);
  });

  test("voice, defaults and thumbnail changes", async () => {
    const { s } = await ready();
    const t = await c.lib.setStory(s.slug, { voice: "fake-en" });
    expect(t.affectedChapters).toBe(3);
    expect((await stateOf(s.slug))[0]).toMatchObject({ state: "lech", reasons: ["giong-toc-do"] });
    await c.lib.setStory(s.slug, { voice: null });
    expect((await stateOf(s.slug)).every((x) => x.state === "co-audio")).toBe(true);

    const other = await c.lib.addStory({ name: "Truyện riêng", voice: "fake-vi" });
    await c.lib.addChapter(other.slug, { input: await textFile(c.dir, "o.txt", chapterText(1)) });
    await run(c.lib);
    const d = await c.lib.setDefaults({ voice: "fake-en" });
    expect(d).toMatchObject({ affectedStories: 1, affectedChapters: 3 });
    expect((await stateOf(other.slug))[0]!.state).toBe("co-audio");
    expect((await stateOf(s.slug))[0]!.reasons).toEqual(["giong-toc-do"]);
    await c.lib.setDefaults({ voice: "fake-vi" });

    // a new thumbnail does not make audio go out of date
    const png = join(c.lib.storyDir(s.slug), s.thumbnail);
    await c.lib.setStory(s.slug, { thumbnail: png });
    expect((await stateOf(s.slug)).every((x) => x.state === "co-audio")).toBe(true);
    const r = await c.lib.setStory(s.slug, { thumbnail: await makeJpeg() });
    expect(r.affectedChapters).toBe(0);
    expect((await stateOf(s.slug)).every((x) => x.state === "co-audio")).toBe(true);
  });

  test("previewStory counts only voice/rate changes", async () => {
    const { s } = await ready();
    expect(c.lib.previewStory(s.slug, {})).toEqual({ affectedChapters: 0 });
    expect(c.lib.previewStory(s.slug, { voice: "fake-en" })).toEqual({ affectedChapters: 3 });
    expect(c.lib.previewStory(s.slug, { rate: 1.5 })).toEqual({ affectedChapters: 3 });
    expect(c.lib.previewStory(s.slug, { rate: 1 })).toEqual({ affectedChapters: 0 });
    // a former background flag is not part of the contract any more and changes nothing
    expect(c.lib.previewStory(s.slug, { background: true } as never)).toEqual({ affectedChapters: 0 });
  });

  test("previewDefaults lists the stories and the chapters that newly go out of date", async () => {
    const { s, ids } = await ready();
    await c.lib.updateChapter(ids[1]!, await textFile(c.dir, "n.txt", chapterText(2, "Thêm câu mới. "))); // already out of date
    const own = await c.lib.addStory({ name: "Tốc độ riêng", rate: 1.2 });
    await addChapters(own.slug, 1);
    await run(c.lib);
    await c.lib.updateChapter(ids[1]!, await textFile(c.dir, "n2.txt", chapterText(2, "Lại thêm câu nữa. ")));
    expect(c.lib.previewDefaults({ rate: 1.496 })).toEqual({
      rate: 1.5, // as it would be saved
      affectedChapters: 2,
      affectedStories: 1,
      stories: [{ slug: s.slug, name: s.name, positions: [1, 3] }],
    });
    expect(c.lib.previewDefaults({ rate: 1 })).toEqual({ rate: 1, affectedChapters: 0, affectedStories: 0, stories: [] });
  });

  test("chapters that become current again do not hide the ones that go out of date", async () => {
    c.lib.db.run("UPDATE settings SET voice = 'fake-vi'");
    const s = await addStory();
    await addChapters(s.slug, 1);
    await run(c.lib);
    await c.lib.setDefaults({ rate: 1.5 });
    await c.lib.addChapter(s.slug, { input: await textFile(c.dir, "two.txt", chapterText(2)) });
    await run(c.lib);
    expect((await stateOf(s.slug)).map((x) => x.state)).toEqual(["lech", "co-audio"]);
    expect(c.lib.previewDefaults({ rate: 1 }).stories.map((x) => x.positions)).toEqual([[2]]);
    expect(await c.lib.setDefaults({ rate: 1 })).toMatchObject({ affectedChapters: 1, affectedStories: 1 });
    expect((await stateOf(s.slug)).map((x) => x.state)).toEqual(["co-audio", "lech"]);
  });

  test("pauseQueue records the reason, and defaults to a manual pause", async () => {
    c.lib.pauseQueue("loi-worker");
    expect(c.lib.queueInfo()).toMatchObject({ paused: true, pauseReason: "loi-worker" });
    c.lib.resumeQueue();
    c.lib.pauseQueue();
    expect(c.lib.queueInfo()).toMatchObject({ paused: true, pauseReason: "tay" });
  });

  test("a rate written two ways is one setting", async () => {
    const { s } = await ready();
    await c.lib.setStory(s.slug, { rate: 1.0 });
    expect((await stateOf(s.slug)).every((x) => x.state === "co-audio")).toBe(true);
  });

  test("an unknown voice is refused; no network only warns", async () => {
    const s = await addStory();
    await expect(c.lib.setStory(s.slug, { voice: "khong-co" })).rejects.toBeInstanceOf(InputError);
    await c.cleanup();
    c = await makeLibrary({ voiceProvider: () => { throw new Error("offline"); } });
    const s2 = await addStory();
    const r = await c.lib.setStory(s2.slug, { voice: "bat-ky" });
    expect(r.warnings.join()).toContain("chưa kiểm tra được giọng");
  });

  test("missing files are reported", async () => {
    const { s } = await ready();
    const st = await stateOf(s.slug);
    await writeFile(join(c.lib.outDir(s.slug), `${st[0]!.audioFile}.mp3`), "x");
    const { rm } = await import("node:fs/promises");
    await rm(join(c.lib.outDir(s.slug), `${st[0]!.audioFile}.mp3`));
    await rm(join(c.lib.outDir(s.slug), `${st[1]!.audioFile}.srt`));
    const after = await stateOf(s.slug);
    expect(after[0]!.state).toBe("mat-file");
    expect(after[1]).toMatchObject({ state: "co-audio", notes: ["thiếu phụ đề"] });
  });
});

describe("work cache kept after a render (spec 2026-12-04-file-tam-giu-lai)", () => {
  const H = 3_600_000;
  async function one() {
    const s = await addStory();
    const [id] = await addChapters(s.slug, 1);
    return { s, id: id! };
  }
  const workRow = (id: number) => c.lib.chapterRow(id);

  test("a finished chapter keeps its work dir and the next render reuses the chunks", async () => {
    const { s, id } = await one();
    const fake = new FakeProvider();
    await run(c.lib, fake);
    expect(existsSync(c.lib.workDir(id))).toBe(true);
    expect(workRow(id).work_complete).toBe(1);
    expect(typeof workRow(id).work_used_at).toBe("number");
    const calls = fake.calls.length;
    expect(calls).toBeGreaterThan(0);
    c.lib.createJob({ story: s.slug });
    const second = await run(c.lib, fake);
    expect(second.summary.done).toBe(1);
    expect(fake.calls.length).toBe(calls);
  });

  test("with keep hours 0 the work dir is removed after publish", async () => {
    c.lib.setSettings({ workKeepHours: 0 });
    const { id } = await one();
    await run(c.lib);
    expect(existsSync(c.lib.workDir(id))).toBe(false);
  });

  test("render again moves work_used_at forward", async () => {
    await c.cleanup();
    let t = 1_000_000;
    c = await makeLibrary({ now: () => t });
    const { s, id } = await one();
    await run(c.lib);
    const first = workRow(id).work_used_at as number;
    t += 5 * H;
    c.lib.createJob({ story: s.slug });
    await run(c.lib);
    expect(workRow(id).work_used_at).toBe(t);
    expect(first).toBeLessThan(t);
  });

  test("keep hours 0 then 48: a cancelled second render is not san-sang (stale work_complete)", async () => {
    c.lib.setSettings({ workKeepHours: 0 });
    const { s, id } = await one();
    await run(c.lib);
    expect(existsSync(c.lib.workDir(id))).toBe(false);
    expect(workRow(id)).toMatchObject({ work_complete: 0, work_used_at: null });
    c.lib.setSettings({ workKeepHours: 48 });
    const { mkdir } = await import("node:fs/promises");
    await mkdir(c.lib.workDir(id), { recursive: true });
    const row = workRow(id);
    c.lib.noteWorkStart(id, { textHash: row.text_hash as string, provider: c.lib.effective(c.lib.storyRow(s.slug)).provider, voice: c.lib.effective(c.lib.storyRow(s.slug)).voice, rate: c.lib.effective(c.lib.storyRow(s.slug)).rate, cacheKey: "k" });
    expect((await stateOf(s.slug))[0]!.voiceCache).not.toBe("san-sang");
  });

  test("a work dir deleted by hand: noteWorkStart with the same snapshot resets work_complete", async () => {
    const { id } = await one();
    await run(c.lib);
    const row = workRow(id);
    expect(row.work_complete).toBe(1);
    const { rm, mkdir } = await import("node:fs/promises");
    await rm(c.lib.workDir(id), { recursive: true });
    await mkdir(c.lib.workDir(id), { recursive: true });
    c.lib.noteWorkStart(id, { textHash: row.work_text_hash as string, provider: row.work_provider as string, voice: row.work_voice as string, rate: row.work_rate as number, cacheKey: row.work_cache_key as string });
    expect(workRow(id).work_complete).toBe(0);
  });

  test("noteWorkStart keeps work_complete for the same snapshot and resets it when the voice changes", async () => {
    const { id } = await one();
    const snap = { textHash: "h", provider: "fake", voice: "v1", rate: 1, cacheKey: "k1" };
    const { mkdir, writeFile } = await import("node:fs/promises");
    await mkdir(join(c.lib.workDir(id), "hash"), { recursive: true });
    await writeFile(join(c.lib.workDir(id), "hash", "00000-a.mp3"), "x");
    c.lib.noteWorkStart(id, snap);
    c.lib.noteVoiceReady(id);
    expect(workRow(id).work_complete).toBe(1);
    c.lib.noteWorkStart(id, snap);
    expect(workRow(id)).toMatchObject({ work_complete: 1, work_text_hash: "h", work_voice: "v1" });
    c.lib.noteWorkStart(id, { ...snap, voice: "v2" });
    expect(workRow(id)).toMatchObject({ work_complete: 0, work_voice: "v2" });
    c.lib.noteWorkStart(id, { ...snap, voice: "v2", rate: 1.2 });
    expect(workRow(id)).toMatchObject({ work_complete: 0, work_rate: 1.2 });
  });

  describe("work_cache_key in the snapshot", () => {
    async function ready(key: string | null) {
      const { id } = await one();
      const snap = { textHash: "h", provider: "fake", voice: "v1", rate: 1, cacheKey: "k1" };
      const { mkdir, writeFile } = await import("node:fs/promises");
      await mkdir(join(c.lib.workDir(id), "hash"), { recursive: true });
      await writeFile(join(c.lib.workDir(id), "hash", "00000-a.mp3"), "x");
      c.lib.noteWorkStart(id, snap);
      c.lib.noteVoiceReady(id);
      c.lib.db.run("UPDATE chapters SET work_cache_key = ? WHERE id = ?", key, id);
      return { id, snap };
    }
    test("a NULL key (old data) is not lowered and gets the new key", async () => {
      const { id, snap } = await ready(null);
      c.lib.noteWorkStart(id, snap);
      expect(workRow(id)).toMatchObject({ work_complete: 1, work_cache_key: "k1" });
    });
    test("the same key keeps work_complete", async () => {
      const { id, snap } = await ready("k1");
      c.lib.noteWorkStart(id, snap);
      expect(workRow(id)).toMatchObject({ work_complete: 1, work_cache_key: "k1" });
    });
    test("a different key resets work_complete and records the new key", async () => {
      const { id, snap } = await ready("k1");
      c.lib.noteWorkStart(id, { ...snap, cacheKey: "k2" });
      expect(workRow(id)).toMatchObject({ work_complete: 0, work_cache_key: "k2" });
    });
    test("a different key and a different voice also reset", async () => {
      const { id, snap } = await ready("k1");
      c.lib.noteWorkStart(id, { ...snap, cacheKey: "k2", voice: "v2" });
      expect(workRow(id)).toMatchObject({ work_complete: 0, work_cache_key: "k2", work_voice: "v2" });
    });
  });
});

describe("audio label follows the cache identity", () => {
  let current: FakeProvider;
  let calls: number;
  let broken: boolean;
  beforeEach(async () => {
    await c.cleanup();
    calls = 0;
    broken = false;
    current = Object.assign(new FakeProvider({ maxChunkChars: 1000 }), { cacheTag: "" });
    c = await makeLibrary({
      voiceProvider: () => {
        calls++;
        if (broken) throw new UnknownProviderError("gone");
        return current;
      },
    });
    c.lib.db.run("UPDATE settings SET voice = 'fake-vi'");
  });
  const withChapters = async (n: number) => {
    const s = await addStory();
    const ids = await addChapters(s.slug, n);
    await run(c.lib, current);
    return { s, ids };
  };
  const labels = async (slug: string) => (await stateOf(slug)).map((x) => x.voiceCache);

  test("same provider config: san-sang; a new maxChunkChars or cacheTag: can-tao", async () => {
    const { s } = await withChapters(1);
    expect(await labels(s.slug)).toEqual(["san-sang"]);
    current = Object.assign(new FakeProvider({ maxChunkChars: 200 }), { cacheTag: "" });
    expect(await labels(s.slug)).toEqual(["can-tao"]);
    current = Object.assign(new FakeProvider({ maxChunkChars: 1000 }), { cacheTag: "other" });
    expect(await labels(s.slug)).toEqual(["can-tao"]);
    current = Object.assign(new FakeProvider({ maxChunkChars: 1000 }), { cacheTag: "" });
    expect(await labels(s.slug)).toEqual(["san-sang"]);
  });

  test("a NULL key (old data) is never lowered", async () => {
    const { s } = await withChapters(1);
    c.lib.db.run("UPDATE chapters SET work_cache_key = NULL");
    current = Object.assign(new FakeProvider({ maxChunkChars: 200 }), { cacheTag: "" });
    expect(await labels(s.slug)).toEqual(["san-sang"]);
  });

  test("a provider that cannot be built keeps the label and does not throw", async () => {
    const { s } = await withChapters(1);
    broken = true;
    expect(await labels(s.slug)).toEqual(["san-sang"]);
  });

  test("the provider is built once per listing, however many chapters", async () => {
    const { s } = await withChapters(3);
    calls = 0;
    expect(await labels(s.slug)).toEqual(["san-sang", "san-sang", "san-sang"]);
    expect(calls).toBe(1);
  });
});

describe("audio state of a chapter", () => {
  const H = 3_600_000;
  async function rendered() {
    c.lib.db.run("UPDATE settings SET voice = 'fake-vi'");
    const s = await addStory();
    const [id] = await addChapters(s.slug, 1);
    await run(c.lib);
    return { s, id: id! };
  }
  const audio = async (slug: string) => (await stateOf(slug))[0]!;

  test("audio is san-sang after a render, with the expiry", async () => {
    const { s, id } = await rendered();
    const used = c.lib.chapterRow(id).work_used_at as number;
    expect(await audio(s.slug)).toMatchObject({ voiceCache: "san-sang", voiceCacheExpiresAt: used + 48 * H });
    expect((await c.lib.showChapter(id)).voiceCache).toBe("san-sang");
  });

  test("audio is can-tao when the text, the voice or the speed changed", async () => {
    const { s, id } = await rendered();
    await c.lib.setStory(s.slug, { voice: "fake-en" });
    expect(await audio(s.slug)).toMatchObject({ voiceCache: "can-tao", voiceCacheExpiresAt: null });
    await c.lib.setStory(s.slug, { voice: null });
    expect((await audio(s.slug)).voiceCache).toBe("san-sang");
    await c.lib.setDefaults({ rate: 1.25 });
    expect((await audio(s.slug)).voiceCache).toBe("can-tao");
    await c.lib.setDefaults({ rate: 1 });
    expect((await audio(s.slug)).voiceCache).toBe("san-sang");
    await c.lib.updateChapter(id, await textFile(c.dir, "n.txt", chapterText(1, "Thêm câu mới. ")));
    expect((await audio(s.slug)).voiceCache).toBe("can-tao");
  });

  test("audio is can-tao when the work dir was deleted by hand", async () => {
    const { s, id } = await rendered();
    const { rm } = await import("node:fs/promises");
    await rm(c.lib.workDir(id), { recursive: true });
    expect(await audio(s.slug)).toMatchObject({ voiceCache: "can-tao", voiceCacheExpiresAt: null });
  });

  test("audio is mot-phan after a cancelled run and san-sang after it resumes", async () => {
    await c.cleanup();
    let fake!: FakeProvider;
    c = await makeLibrary({ voiceProvider: () => fake });
    c.lib.setSettings({ autoJob: false });
    c.lib.db.run("UPDATE settings SET voice = 'fake-vi'");
    const s = await addStory();
    const { id } = await c.lib.addChapter(s.slug, { input: await textFile(c.dir, "l.txt", chapterText(1, "Một câu khá dài để chia thành nhiều đoạn nhỏ. ".repeat(40))) });
    const j = c.lib.createJob({ story: s.slug });
    fake = new FakeProvider({ maxChunkChars: 60, delayMs: 40, onCall: () => { if (fake.calls.length === 3) c.lib.cancelJob(j.jobId); } });
    await run(c.lib, fake);
    expect(c.lib.getJob(j.jobId).status).toBe("da-huy");
    expect(await audio(s.slug)).toMatchObject({ voiceCache: "mot-phan" });
    expect((await audio(s.slug)).voiceCacheExpiresAt).toBe((c.lib.chapterRow(id).work_used_at as number) + 48 * H);
    c.lib.createJob({ story: s.slug });
    const again = new FakeProvider({ maxChunkChars: 60 });
    await run(c.lib, again);
    expect(again.calls.length).toBeGreaterThan(0);
    expect((await audio(s.slug)).voiceCache).toBe("san-sang");
  });

  test("audio is dang-xu-ly while the chapter is in an unfinished job", async () => {
    const { s } = await rendered();
    c.lib.createJob({ story: s.slug });
    expect((await audio(s.slug)).voiceCache).toBe("dang-xu-ly");
  });

  test("audio is can-tao for a chapter that never rendered", async () => {
    c.lib.setSettings({ autoJob: false });
    const s = await addStory();
    await addChapters(s.slug, 1);
    expect(await audio(s.slug)).toMatchObject({ voiceCache: "can-tao", voiceCacheExpiresAt: null });
  });

  test("a work_used_at in the future still gives a finite voiceCacheExpiresAt", async () => {
    const { s, id } = await rendered();
    c.lib.db.run("UPDATE chapters SET work_used_at = ? WHERE id = ?", Date.now() + 1000 * H, id);
    const a = await audio(s.slug);
    expect(a.voiceCache).toBe("san-sang");
    expect(Number.isFinite(a.voiceCacheExpiresAt)).toBe(true);
  });
});

describe("story description", () => {
  test("set, show, clear, never outdates videos", async () => {
    c.lib.db.run("UPDATE settings SET voice = 'fake-vi'");
    const s = await c.lib.addStory({ name: "Kiếm Lai", description: "  Thiếu niên ở trấn nhỏ.  " });
    expect(s.description).toBe("Thiếu niên ở trấn nhỏ.");
    expect((await c.lib.showStory(s.slug)).description).toBe("Thiếu niên ở trấn nhỏ.");
    await addChapters(s.slug, 1);
    await run(c.lib);
    const r = await c.lib.setStory(s.slug, { description: "Khác" });
    expect(r.affectedChapters).toBe(0);
    expect((await stateOf(s.slug))[0]!.state).toBe("co-audio");
    expect((await c.lib.listStories())[0]!.description).toBe("Khác");
    expect((await c.lib.setStory(s.slug, { description: "   " })).description).toBeNull();
    expect((await c.lib.addStory({ name: "Không mô tả" })).description).toBeNull();
  });

  test("listStories counts the chapters that are new (is_new = 1)", async () => {
    const s = await c.lib.addStory({ name: "Có chương mới" });
    await addChapters(s.slug, 3);
    expect((await c.lib.listStories())[0]!.newChapters).toBe(0);
    c.lib.db.run("UPDATE chapters SET is_new = 1 WHERE story_id = ? AND position <= 2", s.id);
    expect((await c.lib.listStories())[0]!.newChapters).toBe(2);
  });

  test("a description in NFD is stored as NFC", async () => {
    const s = await c.lib.addStory({ name: "A", description: "Truyện hay".normalize("NFD") });
    expect((await c.lib.showStory(s.slug)).description).toBe("Truyện hay".normalize("NFC"));
  });
});

async function makeJpeg(): Promise<string> {
  const { execFileSync } = await import("node:child_process");
  const t = await getTools();
  const out = join(c.dir, "bg.jpg");
  execFileSync(t.ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=64x64", "-frames:v", "1", out]);
  return out;
}

describe("dedupe by source url", () => {
  test("unchanged, updated, BOM/CRLF-insensitive, title follows", async () => {
    const s = await addStory();
    const url = "https://example.com/c1";
    const a = await c.lib.addChapter(s.slug, { input: await textFile(c.dir, "1.txt", chapterText(1)), sourceUrl: url });
    expect(a.action).toBe("added");
    const bomCrlf = "﻿" + chapterText(1).replace(/\n/g, "\r\n");
    const same = await c.lib.addChapter(s.slug, { input: await textFile(c.dir, "2.txt", bomCrlf), sourceUrl: url });
    expect(same).toMatchObject({ id: a.id, action: "unchanged" });
    const diff = await c.lib.addChapter(s.slug, { input: await textFile(c.dir, "3.txt", chapterText(1, "Khác. ")), sourceUrl: url, title: "Tên mới" });
    expect(diff).toMatchObject({ id: a.id, action: "updated" });
    expect((await c.lib.showChapter(a.id)).title).toBe("Tên mới");
    expect((await c.lib.showStory(s.slug)).chapterList).toHaveLength(1);
    // update with identical content does nothing
    expect((await c.lib.updateChapter(a.id, await textFile(c.dir, "4.txt", chapterText(1, "Khác. ")))).action).toBe("unchanged");
  });

  test("updated chapters do not enter the auto job; title comes from the heading", async () => {
    const s = await addStory();
    const a = await c.lib.addChapter(s.slug, { input: await textFile(c.dir, "1.txt", chapterText(1)), sourceUrl: "u" });
    await run(c.lib);
    const upd = await c.lib.addChapter(s.slug, { input: await textFile(c.dir, "2.txt", chapterText(1, "Sửa. ")), sourceUrl: "u" });
    expect(upd.jobId).toBeNull();
    expect((await c.lib.showChapter(a.id)).inJob).toBeNull();
    expect((await c.lib.showChapter(a.id)).title).toBe("Chương 1: Khởi đầu");
  });
});

describe("move, retitle, delete", () => {
  async function ready() {
    const s = await addStory();
    const ids = await addChapters(s.slug, 3);
    await run(c.lib);
    return { s, ids };
  }
  const names = async (slug: string) => (await readdir(c.lib.outDir(slug))).filter((n) => n.endsWith(".mp3")).sort();

  test("move renames files without making anything outdated; retitle renames only", async () => {
    const { s, ids } = await ready();
    const r = await c.lib.moveChapter(ids[2]!, 1);
    expect(r.warnings).toEqual([]);
    expect(await names(s.slug)).toEqual(["00001 - Chương 3 Khởi đầu.mp3", "00002 - Chương 1 Khởi đầu.mp3", "00003 - Chương 2 Khởi đầu.mp3"]);
    expect((await stateOf(s.slug)).every((x) => x.state === "co-audio")).toBe(true);
    await c.lib.setChapter(ids[2]!, { title: "Mới/Tinh*?" });
    expect(await names(s.slug)).toContain("00001 - Mới Tinh.mp3");
    expect((await stateOf(s.slug)).every((x) => x.state === "co-audio")).toBe(true);
    await expect(c.lib.moveChapter(ids[0]!, 9)).rejects.toBeInstanceOf(InputError);
  });

  test("a rename that is blocked leaves the chapter pending and is fixed by the next operation", async () => {
    const { s, ids } = await ready();
    let blocked = true;
    const { rename } = await import("node:fs/promises");
    await c.cleanup();
    // reopen with a rename that fails while "blocked"
    const dir = c.dir;
    void dir;
    c = await makeLibrary({ fsOps: { rename: async (a, b) => { if (blocked && a.includes("Chương 1")) throw Object.assign(new Error("EBUSY"), { code: "EBUSY" }); return rename(a, b); } } });
    const s2 = await addStory();
    const ids2 = await addChapters(s2.slug, 3);
    await run(c.lib);
    void s; void ids;
    const r = await c.lib.moveChapter(ids2[2]!, 1);
    expect(r.warnings.length).toBeGreaterThan(0);
    const st = await stateOf(s2.slug);
    expect(st.find((x) => x.id === ids2[0])!.renamePending).toBe(true);
    expect(st.every((x) => x.state === "co-audio")).toBe(true);
    blocked = false;
    const r2 = await c.lib.setChapter(ids2[1]!, { title: "Hai" });
    expect(r2.warnings).toEqual([]);
    expect((await stateOf(s2.slug)).every((x) => !x.renamePending)).toBe(true);
    expect(await names(s2.slug)).toEqual(["00001 - Chương 3 Khởi đầu.mp3", "00002 - Chương 1 Khởi đầu.mp3", "00003 - Hai.mp3"]);
  });

  test("files left as .tmp-<id> by a rename that died half way are put back and the rename finishes (D3)", async () => {
    const { s, ids } = await ready();
    const { rename, readdir: ls } = await import("node:fs/promises");
    const out = c.lib.outDir(s.slug);
    const row = c.lib.db.get("SELECT audio_file FROM chapters WHERE id = ?", ids[0]!)!;
    const home = String(row.audio_file);
    c.lib.db.run("UPDATE chapters SET wanted_file = ?, rename_pending = 1 WHERE id = ?", "00009 - Đã đổi", ids[0]!);
    // the process died after step 1: the files sit under the temporary name
    await rename(join(out, `${home}.mp3`), join(out, `.tmp-${ids[0]}.mp3`));
    const hadSrt = existsSync(join(out, `${home}.srt`));
    if (hadSrt) await rename(join(out, `${home}.srt`), join(out, `.tmp-${ids[0]}.srt`));
    const warnings = await c.lib.retryPending();
    expect(warnings).toEqual([]);
    const left = await ls(out);
    expect(left.filter((n) => n.startsWith(".tmp-"))).toEqual([]);
    expect(left).toContain("00009 - Đã đổi.mp3");
    if (hadSrt) expect(left).toContain("00009 - Đã đổi.srt");
    expect(c.lib.db.get("SELECT audio_file, rename_pending FROM chapters WHERE id = ?", ids[0]!)).toMatchObject({ audio_file: "00009 - Đã đổi", rename_pending: 0 });
  });

  test("a rename that died after the .mp3 reached its new name finishes on the next sync instead of losing the audio", async () => {
    const { s, ids } = await ready();
    const { rename, writeFile: wf, readdir: ls } = await import("node:fs/promises");
    const out = c.lib.outDir(s.slug);
    const home = String(c.lib.db.get("SELECT audio_file FROM chapters WHERE id = ?", ids[0]!)!.audio_file);
    if (!existsSync(join(out, `${home}.srt`))) await wf(join(out, `${home}.srt`), "1\n");
    c.lib.db.run("UPDATE chapters SET wanted_file = ?, rename_pending = 1 WHERE id = ?", "00009 - Đã đổi", ids[0]!);
    // step 1 moved both files to .tmp-<id>, step 2 moved the .mp3 to the new name, then the process died
    await rename(join(out, `${home}.mp3`), join(out, "00009 - Đã đổi.mp3"));
    await rename(join(out, `${home}.srt`), join(out, `.tmp-${ids[0]}.srt`));
    const warnings = await c.lib.retryPending();
    expect(warnings).toEqual([]);
    const left = await ls(out);
    expect(left.filter((n) => n.startsWith(".tmp-"))).toEqual([]);
    expect(left).toEqual(expect.arrayContaining(["00009 - Đã đổi.mp3", "00009 - Đã đổi.srt"]));
    expect(left).not.toContain(`${home}.srt`);
    expect(c.lib.db.get("SELECT audio_file, rename_pending FROM chapters WHERE id = ?", ids[0]!)).toMatchObject({ audio_file: "00009 - Đã đổi", rename_pending: 0 });
    expect((await stateOf(s.slug)).find((x) => x.id === ids[0])!.state).toBe("co-audio");
  });

  test("a missing .mp3 does not take over another chapter's file that already has the wanted name", async () => {
    const { s, ids } = await ready();
    const { rm: del } = await import("node:fs/promises");
    const out = c.lib.outDir(s.slug);
    const home = String(c.lib.db.get("SELECT audio_file FROM chapters WHERE id = ?", ids[0]!)!.audio_file);
    const other = String(c.lib.db.get("SELECT audio_file FROM chapters WHERE id = ?", ids[1]!)!.audio_file);
    c.lib.db.run("UPDATE chapters SET wanted_file = ?, rename_pending = 1 WHERE id = ?", other, ids[0]!);
    await del(join(out, `${home}.mp3`));
    await c.lib.retryPending();
    expect(c.lib.db.get("SELECT audio_file, rename_pending FROM chapters WHERE id = ?", ids[0]!)).toMatchObject({ audio_file: home, rename_pending: 1 });
    expect(existsSync(join(out, `${other}.mp3`))).toBe(true);
  });

  test("a .tmp-<id> file next to the real one is not overwritten: both stay and a warning says so (D3)", async () => {
    const { s, ids } = await ready();
    const { writeFile: wf, readFile: rf } = await import("node:fs/promises");
    const out = c.lib.outDir(s.slug);
    const home = String(c.lib.db.get("SELECT audio_file FROM chapters WHERE id = ?", ids[0]!)!.audio_file);
    c.lib.db.run("UPDATE chapters SET wanted_file = ?, rename_pending = 1 WHERE id = ?", "00009 - Đã đổi", ids[0]!);
    await wf(join(out, `.tmp-${ids[0]}.mp3`), "giữ lại");
    const warnings = await c.lib.retryPending();
    expect(warnings.join("\n")).toContain(`.tmp-${ids[0]}.mp3`);
    expect(await rf(join(out, `.tmp-${ids[0]}.mp3`), "utf8")).toBe("giữ lại");
    expect(existsSync(join(out, `${home}.mp3`))).toBe(true);
  });

  test("deleting a chapter removes its files and cache, shifts positions, drops it from jobs", async () => {
    const { s, ids } = await ready();
    const job = c.lib.createJob({ story: s.slug, chapters: [ids[1]!, ids[2]!] });
    const { mkdir } = await import("node:fs/promises");
    await mkdir(c.lib.workDir(ids[1]!), { recursive: true });
    await c.lib.deleteChapter(ids[1]!);
    expect(existsSync(c.lib.textPath(s.slug, ids[1]!))).toBe(false);
    expect(existsSync(c.lib.workDir(ids[1]!))).toBe(false);
    expect(await names(s.slug)).toEqual(["00001 - Chương 1 Khởi đầu.mp3", "00002 - Chương 3 Khởi đầu.mp3"]);
    const j = c.lib.getJob(job.jobId);
    expect(j.items.find((i) => i.status === "bo-qua")).toBeTruthy();
    expect((await stateOf(s.slug)).map((x) => x.position)).toEqual([1, 2]);
    await expect(c.lib.showChapter(ids[1]!)).rejects.toBeInstanceOf(NotFound);
  });

  test("deleting a story removes its folder, rows and its jobs", async () => {
    const { s } = await ready();
    const other = await c.lib.addStory({ name: "Khác" });
    const [oc] = await addChapters(other.slug, 1);
    await run(c.lib);
    const mixed = c.lib.createJob({ story: s.slug });
    const r = await c.lib.deleteStory(s.slug);
    expect(r.deletedAudios).toBe(3);
    expect(existsSync(c.lib.storyDir(s.slug))).toBe(false);
    expect(() => c.lib.getJob(mixed.jobId)).toThrow(NotFound);
    expect((await c.lib.showChapter(oc!)).story).toBe(other.slug);
  });
});

describe("ensureOutDir", () => {
  test("creates and returns the story's out folder, even before any video", async () => {
    const s = await addStory("Truyện A");
    const p = await c.lib.ensureOutDir(s.slug);
    expect(p).toBe(join(c.lib.root, s.slug, "out"));
    expect(existsSync(p)).toBe(true);
    expect(await c.lib.ensureOutDir(s.slug)).toBe(p);
  });

  test("an unknown story throws NotFound and creates nothing", async () => {
    await expect(c.lib.ensureOutDir("khong-co")).rejects.toBeInstanceOf(NotFound);
    expect(existsSync(join(c.lib.root, "khong-co"))).toBe(false);
  });
});

describe("a voice is a provider + voice pair", () => {
  async function withAudio(n = 1) {
    c.lib.db.run("UPDATE settings SET voice = 'fake-vi'");
    const s = await addStory();
    await addChapters(s.slug, n);
    await run(c.lib);
    return s;
  }

  test("a story that follows the default stays null after migration", async () => {
    const s = await addStory();
    expect(await c.lib.showStory(s.slug)).toMatchObject({ provider: null, voice: null, effectiveProvider: "edge" });
  });

  test("audio made through the fake provider records the effective provider, not 'fake'", async () => {
    await withAudio();
    expect(c.lib.db.get("SELECT audio_provider AS p FROM chapters")!.p).toBe("edge");
  });

  test("story with voice but no provider takes the default provider, and keeps its own afterwards", async () => {
    c.lib.db.run("UPDATE settings SET provider = 'fake', voice = 'fake-vi'");
    const a = await c.lib.addStory({ name: "A", voice: "fake-en" });
    expect(await c.lib.showStory(a.slug)).toMatchObject({ provider: "fake", voice: "fake-en", effectiveProvider: "fake" });
    c.lib.db.run("UPDATE settings SET provider = 'edge'");
    const r = await c.lib.setStory(a.slug, { voice: "fake-vi" });
    expect(r).toMatchObject({ provider: "fake", voice: "fake-vi", effectiveProvider: "fake" });
  });

  test("changing story provider marks outdated", async () => {
    const s = await withAudio(1);
    expect(c.lib.previewStory(s.slug, { provider: "fake", voice: "fake-vi" }).affectedChapters).toBe(1);
    const r = await c.lib.setStory(s.slug, { provider: "fake", voice: "fake-vi" });
    expect(r.affectedChapters).toBe(1);
    expect((await stateOf(s.slug))[0]).toMatchObject({ state: "lech", reasons: ["giong-toc-do"] });
    await c.lib.setStory(s.slug, { voice: null });
    expect((await stateOf(s.slug))[0]!.state).toBe("co-audio");
  });

  test("a provider that does not exist, or is not a TTS provider, is InputError", async () => {
    await c.cleanup();
    c = await makeLibrary({ voiceProvider: undefined });
    const before = process.env.N2A_CONFIG_DIR;
    process.env.N2A_CONFIG_DIR = join(c.dir, "cfg");
    try {
      const s = await addStory();
      const err = await c.lib.setStory(s.slug, { provider: "google", voice: "x" }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(InputError);
      expect((err as Error).message).toBe("Provider 'google' không còn tồn tại. Hãy chọn giọng khác cho truyện.");
      await saveCustomProvider({ id: "c-img000", kind: "image", label: "Ảnh", baseUrl: "http://localhost:1/v1", apiKey: "", model: "", extra: {} });
      const image = await c.lib.setStory(s.slug, { provider: "c-img000", voice: "x" }).catch((e: unknown) => e);
      expect(image).toBeInstanceOf(InputError);
      await expect(c.lib.setDefaults({ provider: "azure", voice: "x" })).rejects.toThrow(/không còn tồn tại/);
      expect(await c.lib.showStory(s.slug)).toMatchObject({ provider: null, voice: null });
      expect(c.lib.getDefaults().provider).toBe("edge");
    } finally {
      if (before === undefined) delete process.env.N2A_CONFIG_DIR;
      else process.env.N2A_CONFIG_DIR = before;
    }
  });

  test("the pair stays whole: voice null or provider null clears both, a lone provider is refused", async () => {
    const s = await addStory();
    const pinned = () => c.lib.setStory(s.slug, { provider: "fake", voice: "fake-en" });
    await pinned();
    expect(await c.lib.showStory(s.slug)).toMatchObject({ provider: "fake", voice: "fake-en" });
    await c.lib.setStory(s.slug, { voice: null });
    expect(await c.lib.showStory(s.slug)).toMatchObject({ provider: null, voice: null });
    await pinned();
    await c.lib.setStory(s.slug, { provider: null });
    expect(await c.lib.showStory(s.slug)).toMatchObject({ provider: null, voice: null });
    await expect(c.lib.setStory(s.slug, { provider: "fake" })).rejects.toBeInstanceOf(InputError);
    await expect(c.lib.setStory(s.slug, { provider: "fake", voice: null })).rejects.toBeInstanceOf(InputError);
    await expect(c.lib.setStory(s.slug, { provider: null, voice: "fake-en" })).rejects.toBeInstanceOf(InputError);
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM stories WHERE (provider IS NULL) != (voice IS NULL)")!.n).toBe(0);
  });

  test("previewStory understands the pair too", async () => {
    const s = await withAudio(1);
    expect(c.lib.previewStory(s.slug, { voice: "fake-vi" }).affectedChapters).toBe(0);
    expect(c.lib.previewStory(s.slug, { provider: "fake", voice: "fake-vi" }).affectedChapters).toBe(1);
    expect(c.lib.previewStory(s.slug, { provider: null }).affectedChapters).toBe(0);
  });

  test("setDefaults takes a pair; a voice alone keeps the provider; a new provider alone is refused", async () => {
    expect(c.lib.getDefaults()).toMatchObject({ provider: "edge", voice: "vi-VN-HoaiMyNeural" });
    expect(await c.lib.setDefaults({ provider: "fake", voice: "fake-en" })).toMatchObject({ provider: "fake", voice: "fake-en" });
    expect(await c.lib.setDefaults({ voice: "fake-vi" })).toMatchObject({ provider: "fake", voice: "fake-vi" });
    await expect(c.lib.setDefaults({ provider: "edge" })).rejects.toBeInstanceOf(InputError);
    expect(c.lib.getDefaults()).toMatchObject({ provider: "fake", voice: "fake-vi" });
    expect(await c.lib.setDefaults({ provider: "fake", rate: 1.1 })).toMatchObject({ provider: "fake", voice: "fake-vi", rate: 1.1 });
  });

  test("changing the default provider marks the stories that follow it", async () => {
    const s = await withAudio(2);
    const pre = c.lib.previewDefaults({ provider: "fake", voice: "fake-vi" });
    expect(pre).toMatchObject({ affectedChapters: 2, affectedStories: 1 });
    expect(await c.lib.setDefaults({ provider: "fake", voice: "fake-vi" })).toMatchObject({ affectedChapters: 2, affectedStories: 1 });
    expect((await stateOf(s.slug)).map((x) => x.state)).toEqual(["lech", "lech"]);
  });
});

describe("changing the default voice with stories kept on the old one", () => {
  // a and b follow the default (edge · fake-vi); c pins fake · fake-en
  async function threeStories() {
    c.lib.db.run("UPDATE settings SET voice = 'fake-vi'");
    await c.lib.addStory({ name: "A" });
    await c.lib.addStory({ name: "B" });
    await c.lib.addStory({ name: "C", provider: "fake", voice: "fake-en" });
  }
  const pair = async (slug: string) => {
    const i = await c.lib.showStory(slug);
    return { provider: i.provider, voice: i.voice, effectiveProvider: i.effectiveProvider, effectiveVoice: i.effectiveVoice };
  };

  test("previewDefaultVoice lists only the stories that follow the default, in order, with the old pair", async () => {
    await threeStories();
    const pre = c.lib.previewDefaultVoice({ provider: "fake", voice: "fake-en" });
    expect(pre.stories.map((x) => x.slug)).toEqual(["a", "b"]);
    expect(pre.stories[0]).toEqual({ slug: "a", name: "A", affectedChapters: 0 });
    expect(pre.old).toEqual({ provider: "edge", voice: "fake-vi" });
  });

  test("previewDefaultVoice counts the chapters with a video that would go out of date", async () => {
    await threeStories();
    await c.lib.addChapter("a", { input: await textFile(c.dir, "pa.txt", chapterText(1)) });
    await c.lib.addChapter("c", { input: await textFile(c.dir, "pc.txt", chapterText(1)) });
    await run(c.lib);
    const pre = c.lib.previewDefaultVoice({ provider: "fake", voice: "fake-en" });
    expect(pre.stories.map((x) => [x.slug, x.affectedChapters])).toEqual([["a", 1], ["b", 0]]);
    expect(c.lib.previewDefaultVoice({ provider: "edge", voice: "fake-vi" }).stories.map((x) => x.affectedChapters)).toEqual([0, 0]);
  });

  test("keep pins a story to the old pair; the others follow the new one; a pinned story is untouched", async () => {
    await threeStories();
    const r = await c.lib.setDefaults({ provider: "fake", voice: "fake-en", keep: ["b"] });
    expect(r).toMatchObject({ provider: "fake", voice: "fake-en" });
    expect(await pair("a")).toEqual({ provider: null, voice: null, effectiveProvider: "fake", effectiveVoice: "fake-en" });
    expect(await pair("b")).toEqual({ provider: "edge", voice: "fake-vi", effectiveProvider: "edge", effectiveVoice: "fake-vi" });
    expect(await pair("c")).toMatchObject({ provider: "fake", voice: "fake-en" });
  });

  test("kept stories do not count as affected", async () => {
    await threeStories();
    await c.lib.addChapter("b", { input: await textFile(c.dir, "pb.txt", chapterText(1)) });
    await run(c.lib);
    const r = await c.lib.setDefaults({ provider: "fake", voice: "fake-en", keep: ["b"] });
    expect(r).toMatchObject({ affectedChapters: 0, affectedStories: 0 });
    expect((await stateOf("b"))[0]!.state).toBe("co-audio");
  });

  test("keep naming a pinned story or an unknown one is an InputError and changes nothing", async () => {
    await threeStories();
    const bad = await c.lib.setDefaults({ provider: "fake", voice: "fake-en", keep: ["c"] }).catch((e: unknown) => e);
    expect(bad).toBeInstanceOf(InputError);
    expect((bad as Error).message).toBe("Truyện 'c' không dùng giọng mặc định.");
    await expect(c.lib.setDefaults({ provider: "fake", voice: "fake-en", keep: ["khong-co"] })).rejects.toBeInstanceOf(InputError);
    await expect(c.lib.setDefaults({ provider: "fake", voice: "fake-en", keep: ["b", "c"] })).rejects.toBeInstanceOf(InputError);
    expect(c.lib.getDefaults()).toMatchObject({ provider: "edge", voice: "fake-vi" });
    expect(await pair("b")).toMatchObject({ provider: null, voice: null });
  });

  test("keep has no effect when the voice does not change", async () => {
    await threeStories();
    await c.lib.setDefaults({ rate: 1.2, keep: ["b"] });
    expect(await pair("b")).toMatchObject({ provider: null, voice: null });
    expect(c.lib.getDefaults().rate).toBe(1.2);
  });
});

describe("taking a provider away from the stories that pin it", () => {
  test("moveStoriesToDefault clears provider and voice but keeps the story's own rate", async () => {
    const s = await c.lib.addStory({ name: "Riêng", provider: "fake", voice: "fake-en", rate: 1.2 });
    const other = await c.lib.addStory({ name: "Khác", provider: "edge", voice: "fake-vi" });
    expect(await c.lib.moveStoriesToDefault("fake")).toEqual({ moved: 1 });
    expect(await c.lib.showStory(s.slug)).toMatchObject({ provider: null, voice: null, rate: 1.2, effectiveProvider: "edge" });
    expect(await c.lib.showStory(other.slug)).toMatchObject({ provider: "edge", voice: "fake-vi" });
  });

  test("a default voice that uses the provider blocks the removal", async () => {
    const s = await c.lib.addStory({ name: "Riêng", provider: "fake", voice: "fake-en" });
    c.lib.db.run("UPDATE settings SET provider = 'fake', voice = 'fake-vi'");
    expect(c.lib.previewRemoveProvider("fake").blockedByDefault).toBe(true);
    expect(() => c.lib.moveStoriesToDefault("fake")).toThrow(InputError);
    expect(() => c.lib.moveStoriesToDefault("fake")).toThrow("Hãy chọn giọng mặc định thuộc provider khác trước khi xóa.");
    expect(await c.lib.showStory(s.slug)).toMatchObject({ provider: "fake", voice: "fake-en" });
    expect(c.lib.previewRemoveProvider("edge").blockedByDefault).toBe(false);
  });

  test("previewRemoveProvider lists only the stories that pin it, with the chapters that would be redone", async () => {
    const a = await c.lib.addStory({ name: "A", provider: "fake", voice: "fake-en" });
    await c.lib.addStory({ name: "B", provider: "fake", voice: "fake-vi" });
    await c.lib.addStory({ name: "C", provider: "edge", voice: "fake-vi" });
    await c.lib.addStory({ name: "D" });
    for (const n of [1, 2]) await c.lib.addChapter(a.slug, { input: await textFile(c.dir, `ra${n}.txt`, chapterText(n)) });
    await run(c.lib);
    const pre = c.lib.previewRemoveProvider("fake");
    expect(pre.blockedByDefault).toBe(false);
    expect(pre.stories).toEqual([
      { slug: "a", name: "A", voice: "fake-en", affectedChapters: 2 },
      { slug: "b", name: "B", voice: "fake-vi", affectedChapters: 0 },
    ]);
    expect(c.lib.previewRemoveProvider("google").stories).toEqual([]);
    // the preview changed nothing, and the move then marks exactly those chapters
    expect(await c.lib.showStory(a.slug)).toMatchObject({ provider: "fake" });
    await c.lib.moveStoriesToDefault("fake");
    expect((await stateOf(a.slug)).map((x) => x.state)).toEqual(["lech", "lech"]);
  });
});

describe("chapters without text (schema 10)", () => {
  async function textless(n: number) {
    c.lib.setSettings({ autoJob: false });
    const s = await addStory();
    const ids = await addChapters(s.slug, n);
    return { s, ids };
  }
  const strip = async (id: number, state: string) => {
    const ch = c.lib.chapterRow(id);
    await rm(c.lib.textPath(c.lib.storyById(ch.story_id).slug, id), { force: true });
    c.lib.db.run("UPDATE chapters SET fetch_state = ?, text_hash = '' WHERE id = ?", state, id);
  };

  test("uploading text to a locked chapter gives it text", async () => {
    const { ids } = await textless(1);
    await strip(ids[0]!, "bi-khoa");
    c.lib.db.run("UPDATE chapters SET fetch_error = 'x' WHERE id = ?", ids[0]!);
    await c.lib.updateChapter(ids[0]!, await textFile(c.dir, "n.txt", chapterText(1)));
    const row = c.lib.chapterRow(ids[0]!);
    expect(row.fetch_state).toBeNull();
    expect(row.fetch_error).toBeNull();
    expect(row.text_hash).not.toBe("");
  });

  test("the worker fails a chapter without text with a clear message", async () => {
    const { s, ids } = await textless(1);
    const j = c.lib.createJob({ story: s.slug });
    await strip(ids[0]!, "chua-tai"); // the race: the text goes away after the job exists
    await run(c.lib);
    const item = c.lib.db.get("SELECT status, error FROM job_items WHERE job_id = ?", j.jobId)!;
    expect(item).toMatchObject({ status: "loi", error: "Chương chưa có nội dung." });
  });

  test("chapter status and story info carry the fetch columns", async () => {
    const { s, ids } = await textless(4);
    await strip(ids[1]!, "chua-tai");
    await strip(ids[2]!, "bi-khoa");
    c.lib.db.run("UPDATE chapters SET fetched_at = 5 WHERE id = ?", ids[2]!);
    await strip(ids[3]!, "bi-khoa");
    const v = await c.lib.showStory(s.slug);
    expect(v.chapterList.map((x) => [x.fetch, x.fetchInferred])).toEqual([[null, false], ["chua-tai", false], ["bi-khoa", false], ["bi-khoa", true]]);
    expect(v).toMatchObject({ source: null, tocDone: false, fetchError: null, fetchCounts: { total: 4, fetched: 1, locked: 2, failed: 0, pending: 1, waiting: 1 } });
  });

  test("a chua-tai chapter gone from the source is pending but never waits for a download", async () => {
    const { s, ids } = await textless(3);
    await strip(ids[1]!, "chua-tai");
    await strip(ids[2]!, "chua-tai");
    c.lib.db.run("UPDATE chapters SET gone_at = 1 WHERE id = ?", ids[2]!);
    expect((await c.lib.showStory(s.slug)).fetchCounts).toEqual({ total: 3, fetched: 1, locked: 0, failed: 0, pending: 2, waiting: 1 });
    expect(c.lib.fetchSummary(s.slug).counts.waiting).toBe(1);
  });
});

test("chapterAudioPath is the mp3 in out/ once the chapter is rendered, else null", async () => {
  const c = await makeLibrary();
  try {
    c.lib.setSettings({ autoJob: false });
    const s = await c.lib.addStory({ name: "Audio" });
    const { id } = await c.lib.addChapter(s.slug, { input: await textFile(c.dir, "a.txt", chapterText(1)) });
    expect(c.lib.chapterAudioPath(id)).toBeNull();
    expect(c.lib.chapterAudioPath(99999)).toBeNull();
    c.lib.createJob({ story: s.slug, chapters: [id] });
    await run(c.lib);
    const path = c.lib.chapterAudioPath(id)!;
    expect(path.startsWith(c.lib.outDir(s.slug))).toBe(true);
    expect(path.endsWith(".mp3")).toBe(true);
    expect(existsSync(path)).toBe(true);
  } finally {
    await c.cleanup();
  }
});
