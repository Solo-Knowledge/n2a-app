import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { makeMedia } from "../media/test-media";
import { CHAPTER_GAP_MS } from "../media/video";
import { parseSrt } from "../subtitles/srt";
import { addAssets, runAssetPrep } from "./assets";
import { chapterText, type Ctx, getTools, makeLibrary, run, textFile } from "./test-helpers";
import { InputError } from "./errors";
import { createVideoJob, DEFAULT_MIX, previewMix, runVideoJob, videoPreview } from "./video";
import type { QueueEvent } from "./worker";

let c: Ctx | undefined;
afterEach(async () => {
  await c?.cleanup();
  c = undefined;
});

const NAME = "Chương 00001–00003";
// About 40 s of fake voice per chapter: long enough for the worker's poll to see a change while ffmpeg runs.
const longText = (n: number, extra = "") => chapterText(n, `${extra}${"Câu văn thêm cho dài. ".repeat(25)}`);

/** A story with 3 chapters rendered by the fake provider, one ready source video and one ready sound. */
async function setup() {
  c = await makeLibrary();
  const lib = c.lib;
  lib.setSettings({ autoJob: false });
  const s = await lib.addStory({ name: "Truyện video" });
  const ids: number[] = [];
  for (let i = 1; i <= 3; i++) ids.push((await lib.addChapter(s.slug, { input: await textFile(c.dir, `c${i}.txt`, longText(i)) })).id);
  lib.createJob({ story: s.slug, missing: true });
  await run(lib);
  const tools = await getTools();
  const vsrc = join(c.dir, "nen.mp4");
  await makeMedia(tools, vsrc, { seconds: 3 });
  const ssrc = join(c.dir, "nhac.wav");
  await makeMedia(tools, ssrc, { seconds: 2, video: false });
  const [v] = addAssets(lib, "video", [vsrc]);
  const [snd] = addAssets(lib, "sound", [ssrc]);
  await runAssetPrep(lib, { tools });
  return { lib, slug: s.slug, storyId: lib.storyRow(s.slug).id as number, ids, v: v!.id, snd: snd!.id };
}

type S = Awaited<ReturnType<typeof setup>>;
const makeJob = (s: S) => createVideoJob(s.lib, s.slug, { from: 1, to: 3, mix: { ...DEFAULT_MIX, videos: [s.v], sounds: [s.snd] } }).jobId;
const videoFiles = (s: S) => (existsSync(s.lib.videoDir(s.slug)) ? readdirSync(s.lib.videoDir(s.slug)).sort() : []);
const workVideoDirs = (s: S) => (existsSync(join(s.lib.root, ".work")) ? readdirSync(join(s.lib.root, ".work")).filter((n) => n.startsWith("video-")) : []);
const job = (s: S, id: number) => s.lib.db.get("SELECT j.*, v.error, v.video_id, v.progress_ms FROM jobs j JOIN video_jobs v ON v.job_id = j.id WHERE j.id = ?", id)!;

/** Runs the queue; `on` sees every event as it comes. */
async function runWith(s: S, on: (e: QueueEvent) => void = () => {}, signal?: AbortSignal) {
  const events: QueueEvent[] = [];
  const r = await run(s.lib, {}, {
    pollMs: 10,
    signal,
    onEvent: (e) => {
      events.push(e);
      on(e);
    },
  });
  return { ...r, events };
}

describe("video job", () => {
  test("a video job publishes Chương 00001–00003.mp4 + .srt, records videos and cleans .work", async () => {
    const s = await setup();
    const jobId = makeJob(s);
    const { events } = await runWith(s);
    expect(videoFiles(s)).toEqual([`${NAME}.mp4`, `${NAME}.srt`]);
    const v = s.lib.db.get("SELECT * FROM videos WHERE story_id = ?", s.storyId)!;
    expect(v).toMatchObject({ file: NAME, from_pos: 1, to_pos: 3, chapters: 3 });
    const durs = s.ids.map((id) => s.lib.db.get("SELECT audio_duration FROM chapters WHERE id = ?", id)!.audio_duration as number);
    const total = durs.reduce((a, b) => a + b, 0) + (2 * CHAPTER_GAP_MS) / 1000;
    expect(Math.abs((v.duration as number) - total)).toBeLessThan(0.5);
    const cues = parseSrt(readFileSync(join(s.lib.videoDir(s.slug), `${NAME}.srt`), "utf8"));
    const start3 = (durs[0]! + durs[1]!) * 1000 + 2 * CHAPTER_GAP_MS;
    expect(cues.at(-1)!.startMs).toBeGreaterThan(start3 - 1);
    expect(cues[0]!.startMs).toBeLessThan(start3);
    expect(workVideoDirs(s)).toEqual([]);
    const j = job(s, jobId);
    expect(j.status).toBe("xong");
    expect(j.video_id).toBe(v.id);
    expect(j.error).toBeNull();
    expect(events.map((e) => e.event)).toContain("video-started");
    expect(events.find((e) => e.event === "video-started")).toEqual({ event: "video-started", jobId, story: "Truyện video" });
    expect(events.find((e) => e.event === "video-done")).toEqual({ event: "video-done", jobId, file: `${NAME}.mp4` });
    expect(events.find((e) => e.event === "job-done")).toEqual({ event: "job-done", jobId, status: "xong" });
  });

  test("a chapter re-rendered or deleted after the job was made fails the job with the list", async () => {
    const s = await setup();
    const jobId = makeJob(s);
    await s.lib.updateChapter(s.ids[1]!, await textFile(c!.dir, "new2.txt", longText(2, "Đã sửa. ")));
    await s.lib.deleteChapter(s.ids[2]!);
    const { events } = await runWith(s);
    const j = job(s, jobId);
    expect(j.status).toBe("xong-co-loi");
    expect(j.error).toContain("Chương 2");
    expect(j.error).toContain("đã bị xoá");
    expect(videoFiles(s)).toEqual([]);
    expect(workVideoDirs(s)).toEqual([]);
    expect(events.find((e) => e.event === "video-failed")).toEqual({ event: "video-failed", jobId, error: j.error });
  });

  test("an asset removed from disk before the run fails the job", async () => {
    const s = await setup();
    const jobId = makeJob(s);
    rmSync(join(s.lib.assetDir("video"), `${s.v}.mp4`));
    await runWith(s);
    const j = job(s, jobId);
    expect(j.status).toBe("xong-co-loi");
    expect(j.error).toContain("nen");
    expect(videoFiles(s)).toEqual([]);
  });

  test("a chapter that lost its .srt is re-rendered by a job made from its id (the dialog's Tạo audio) and is ready again", async () => {
    const s = await setup();
    const ch = s.lib.db.get("SELECT audio_file FROM chapters WHERE id = ?", s.ids[1]!)!;
    rmSync(join(s.lib.outDir(s.slug), `${ch.audio_file}.srt`));
    const before = videoPreview(s.lib, s.slug, 1, 3);
    expect(before.needAudio.map((x) => x.id)).toEqual([s.ids[1]]);
    s.lib.createJob({ story: s.slug, chapters: before.needAudio.map((x) => x.id) });
    await runWith(s);
    const after = videoPreview(s.lib, s.slug, 1, 3);
    expect(after.needAudio).toEqual([]);
    expect(after.ready.map((x) => x.id)).toEqual(s.ids);
  });

  test("a failure on a job that is no longer running (cancelled meanwhile) writes nothing and sends no video-failed", async () => {
    const s = await setup();
    const jobId = makeJob(s);
    rmSync(join(s.lib.assetDir("video"), `${s.v}.mp4`));
    s.lib.db.run("UPDATE jobs SET status = 'da-huy' WHERE id = ?", jobId);
    const events: QueueEvent[] = [];
    const r = await runVideoJob(s.lib, jobId, { tools: await getTools(), signal: new AbortController().signal, owns: () => true, emit: (e) => events.push(e) });
    expect(r).toBe("failed");
    expect(job(s, jobId)).toMatchObject({ status: "da-huy", error: null });
    expect(events.filter((e) => e.event === "video-failed")).toEqual([]);
  });

  test("a failure after the lock was lost leaves the new owner's job alone (lost, nothing written, no event)", async () => {
    const s = await setup();
    const jobId = makeJob(s);
    rmSync(join(s.lib.assetDir("video"), `${s.v}.mp4`));
    s.lib.db.run("UPDATE jobs SET status = 'dang-chay' WHERE id = ?", jobId);
    const events: QueueEvent[] = [];
    const r = await runVideoJob(s.lib, jobId, { tools: await getTools(), signal: new AbortController().signal, owns: () => false, emit: (e) => events.push(e) });
    expect(r).toBe("lost");
    expect(job(s, jobId)).toMatchObject({ status: "dang-chay", error: null });
    expect(events.filter((e) => e.event === "video-failed")).toEqual([]);
  });

  test("a worker that lost the lock does not end the new owner's job when the story is gone", async () => {
    const s = await setup();
    const jobId = makeJob(s);
    s.lib.db.run("UPDATE jobs SET status = 'dang-chay' WHERE id = ?", jobId);
    s.lib.db.run("UPDATE video_jobs SET story_id = NULL WHERE job_id = ?", jobId);
    const r = await runVideoJob(s.lib, jobId, { tools: await getTools(), signal: new AbortController().signal, owns: () => false, emit: () => {} });
    expect(r).toBe("lost");
    expect(s.lib.db.get("SELECT status FROM jobs WHERE id = ?", jobId)!.status).toBe("dang-chay");
  });

  test("story gone on a job that is no longer running (paused): status and details are left as they are", async () => {
    const s = await setup();
    const jobId = makeJob(s);
    s.lib.db.run("UPDATE jobs SET status = 'tam-dung' WHERE id = ?", jobId);
    s.lib.db.run("UPDATE video_jobs SET story_id = NULL, progress_ms = 1234 WHERE job_id = ?", jobId);
    await runVideoJob(s.lib, jobId, { tools: await getTools(), signal: new AbortController().signal, owns: () => true, emit: () => {} });
    expect(job(s, jobId)).toMatchObject({ status: "tam-dung", error: null, progress_ms: 1234 });
  });

  test("pause during ffmpeg → tam-dung, no .part in video/, resume renders from zero to one file", async () => {
    const s = await setup();
    const jobId = makeJob(s);
    const r = await runWith(s, (e) => {
      if (e.event === "video-started") s.lib.pauseQueue();
    });
    expect(r.summary.paused).toBe(true);
    expect(job(s, jobId).status).toBe("tam-dung");
    expect(job(s, jobId).progress_ms).toBe(0);
    expect(videoFiles(s)).toEqual([]);
    expect(workVideoDirs(s)).toEqual([]);
    s.lib.resumeQueue();
    const again = await runWith(s);
    expect(job(s, jobId).status).toBe("xong");
    expect(videoFiles(s)).toEqual([`${NAME}.mp4`, `${NAME}.srt`]);
    expect(s.lib.db.all("SELECT * FROM videos")).toHaveLength(1);
    expect(again.events.filter((e) => e.event === "video-started")).toHaveLength(1);
  });

  test("cancel during ffmpeg → da-huy, nothing published", async () => {
    const s = await setup();
    const jobId = makeJob(s);
    await runWith(s, (e) => {
      if (e.event === "video-started") s.lib.cancelJob(jobId);
    });
    expect(job(s, jobId).status).toBe("da-huy");
    expect(job(s, jobId).video_id).toBeNull();
    expect(videoFiles(s)).toEqual([]);
    expect(workVideoDirs(s)).toEqual([]);
    expect(s.lib.db.all("SELECT * FROM videos")).toHaveLength(0);
  });

  test("interrupt (signal) → job back to the head of the queue; sweepWork removes .work/video-*", async () => {
    const s = await setup();
    const jobId = makeJob(s);
    const id4 = (await s.lib.addChapter(s.slug, { input: await textFile(c!.dir, "c4.txt", chapterText(4)) })).id;
    const audio = s.lib.createJob({ story: s.slug, chapters: [id4] }).jobId;
    const ac = new AbortController();
    const r = await runWith(s, (e) => {
      if (e.event === "video-started") ac.abort();
    }, ac.signal);
    expect(r.summary.interrupted).toBe(true);
    const order = (id: number) => s.lib.db.get("SELECT queue_order FROM jobs WHERE id = ?", id)!.queue_order as number;
    expect(job(s, jobId).status).toBe("cho");
    expect(order(jobId)).toBeLessThan(order(audio));
    expect(s.lib.db.get("SELECT MIN(queue_order) AS n FROM jobs")!.n).toBe(order(jobId));
    expect(videoFiles(s)).toEqual([]);
    // A process that died mid-render leaves its folder behind: the sweep removes it, but never a running job's.
    const left = join(s.lib.root, ".work", `video-${jobId}`);
    mkdirSync(left, { recursive: true });
    writeFileSync(join(left, "c0001.mp3"), "x");
    const other = createVideoJob(s.lib, s.slug, { from: 1, to: 3, mix: { ...DEFAULT_MIX, videos: [s.v] } }).jobId;
    s.lib.db.run("UPDATE jobs SET status = 'dang-chay' WHERE id = ?", other);
    const busy = join(s.lib.root, ".work", `video-${other}`);
    mkdirSync(busy, { recursive: true });
    await s.lib.sweepWork();
    expect(existsSync(left)).toBe(false);
    expect(existsSync(busy)).toBe(true);
  });

  test("two jobs for the same range give '… (2).mp4'", async () => {
    const s = await setup();
    makeJob(s);
    makeJob(s);
    await runWith(s);
    expect(videoFiles(s)).toEqual([`${NAME} (2).mp4`, `${NAME} (2).srt`, `${NAME}.mp4`, `${NAME}.srt`]);
    expect(s.lib.db.all("SELECT file FROM videos ORDER BY id").map((r) => r.file)).toEqual([NAME, `${NAME} (2)`]);
  });

  test("story deleted while rendering → job xong with note, nothing published", async () => {
    const s = await setup();
    const jobId = makeJob(s);
    let deleting: Promise<unknown> | undefined;
    const { events } = await runWith(s, (e) => {
      if (e.event === "video-started") deleting = s.lib.deleteStory(s.slug);
    });
    await deleting;
    const j = s.lib.db.get("SELECT j.status, v.error, v.video_id FROM jobs j JOIN video_jobs v ON v.job_id = j.id WHERE j.id = ?", jobId)!;
    expect(j.status).toBe("xong");
    expect(j.error).toBe("truyện đã bị xoá");
    expect(j.video_id).toBeNull();
    expect(existsSync(s.lib.storyDir(s.slug))).toBe(false);
    expect(s.lib.db.all("SELECT * FROM videos")).toHaveLength(0);
    expect(workVideoDirs(s)).toEqual([]);
    expect(events.some((e) => e.event === "video-done")).toBe(false);
  });

  test("deleting a story keeps the video jobs of other stories", async () => {
    const s = await setup();
    const jobId = makeJob(s);
    const other = await s.lib.addStory({ name: "Truyện khác" });
    await s.lib.deleteStory(other.slug);
    expect(job(s, jobId).status).toBe("cho");
  });

  test("audio jobs queued after a video job wait for it (one worker)", async () => {
    const s = await setup();
    const jobId = makeJob(s);
    const id4 = (await s.lib.addChapter(s.slug, { input: await textFile(c!.dir, "c4.txt", chapterText(4)) })).id;
    const audio = s.lib.createJob({ story: s.slug, chapters: [id4] }).jobId;
    const { events } = await runWith(s);
    const order = events.filter((e) => e.event === "video-done" || e.event === "chapter-started").map((e) => e.event);
    expect(order).toEqual(["video-done", "chapter-started"]);
    expect(job(s, jobId).status).toBe("xong");
    expect(s.lib.db.get("SELECT status FROM jobs WHERE id = ?", audio)!.status).toBe("xong");
  });
});

describe("previewMix", () => {
  const previewDirs = (s: S) => (existsSync(join(s.lib.root, ".work")) ? readdirSync(join(s.lib.root, ".work")).filter((n) => n.startsWith("preview-")) : []);
  const mixOf = (s: S, extra: Partial<typeof DEFAULT_MIX> = {}) => ({ ...DEFAULT_MIX, videos: [s.v], sounds: [s.snd], ...extra });
  const count = (s: S) => s.lib.db.get("SELECT COUNT(*) AS n FROM jobs")!.n as number;

  test("previewMix uses the first ready chapter and leaves nothing behind", async () => {
    const s = await setup();
    const before = count(s);
    const r = await previewMix(s.lib, s.slug, { from: 1, to: 3, mix: mixOf(s) }, { tools: await getTools() });
    expect(r.position).toBe(1);
    expect(r.data.length).toBeGreaterThan(0);
    expect(previewDirs(s)).toEqual([]);
    expect(count(s)).toBe(before);
    expect(s.lib.db.get("SELECT video_mix FROM stories WHERE id = ?", s.storyId)!.video_mix).toBeNull();
  });

  test("previewMix works without a source video", async () => {
    const s = await setup();
    const r = await previewMix(s.lib, s.slug, { from: 2, to: 3, mix: mixOf(s, { videos: [], original: 50 }) }, { tools: await getTools() });
    expect(r.position).toBe(2);
    expect(r.data.length).toBeGreaterThan(0);
  });

  test("previewMix refuses a bad volume, an asset not ready, and a range with no audio", async () => {
    const s = await setup();
    const tools = await getTools();
    const p = (mix: ReturnType<typeof mixOf>, from = 1, to = 3) => previewMix(s.lib, s.slug, { from, to, mix }, { tools });
    await expect(p(mixOf(s, { voice: 201 }))).rejects.toThrow("Âm lượng phải từ 0 đến 200.");
    await expect(p(mixOf(s, { sounds: [9999] }))).rejects.toThrow("Tài nguyên #9999 chưa sẵn sàng.");
    await expect(p(mixOf(s), 3, 1)).rejects.toThrow("Khoảng chương không hợp lệ.");
    await expect(p(mixOf(s), 10, 12)).rejects.toThrow("Không có chương nào có audio trong khoảng này.");
  });

  test("previewMix reports a missing file in Vietnamese", async () => {
    const s = await setup();
    const a = s.lib.db.get("SELECT file FROM assets WHERE id = ?", s.snd)!;
    rmSync(join(s.lib.root, "_assets", "sound", a.file as string));
    const err = await previewMix(s.lib, s.slug, { from: 1, to: 3, mix: mixOf(s) }, { tools: await getTools() }).catch((e) => e);
    expect(err).toBeInstanceOf(InputError);
    expect(err.message).toBe('Không tìm thấy file của tài nguyên "nhac".');
    expect(previewDirs(s)).toEqual([]);
  });

  test("previewMix skips a chapter whose mp3 was deleted and takes the next ready one", async () => {
    const s = await setup();
    const ch = s.lib.db.get("SELECT audio_file FROM chapters WHERE id = ?", s.ids[0]!)!;
    rmSync(join(s.lib.outDir(s.slug), `${ch.audio_file}.mp3`));
    const r = await previewMix(s.lib, s.slug, { from: 1, to: 3, mix: mixOf(s) }, { tools: await getTools() });
    expect(r.position).toBe(2);
    expect(previewDirs(s)).toEqual([]);
  });

  test("an aborted previewMix removes its folder", async () => {
    const s = await setup();
    const ac = new AbortController();
    ac.abort();
    await expect(previewMix(s.lib, s.slug, { from: 1, to: 3, mix: mixOf(s) }, { tools: await getTools(), signal: ac.signal })).rejects.toThrow();
    expect(previewDirs(s)).toEqual([]);
  });
});
