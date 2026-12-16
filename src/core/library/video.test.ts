import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { InputError } from "./errors";
import { chapterText, type Ctx, makeLibrary, textFile } from "./test-helpers";
import { createVideoJob, DEFAULT_MIX, dropVideo, listVideos, videoFileName, videoPreview } from "./video";

let c: Ctx;
beforeEach(async () => {
  c = await makeLibrary({ now: () => 5000 });
});
afterEach(() => c.cleanup());

const DUR = [10, 20.5, 30];

/** 6 chapters: 1-3 co-audio, 4 outdated, 5 locked, 6 no audio; two ready video assets and one sound. */
async function setup() {
  c.lib.setSettings({ autoJob: false });
  const s = await c.lib.addStory({ name: "Truyện thử" });
  const row = c.lib.storyRow(s.slug);
  const ids: number[] = [];
  for (let i = 1; i <= 6; i++) ids.push((await c.lib.addChapter(s.slug, { input: await textFile(c.dir, `c${i}.txt`, chapterText(i)) })).id);
  const eff = c.lib.effective(row);
  const out = c.lib.outDir(s.slug);
  mkdirSync(out, { recursive: true });
  for (let i = 0; i < 4; i++) {
    const file = `0000${i + 1} - Khởi đầu`;
    writeFileSync(join(out, `${file}.mp3`), "x");
    writeFileSync(join(out, `${file}.srt`), "x");
    c.lib.db.run(
      "UPDATE chapters SET audio_file = ?, audio_text_hash = text_hash, audio_provider = ?, audio_voice = ?, audio_rate = ?, audio_duration = ? WHERE id = ?",
      file, eff.provider, eff.voice, eff.rate, DUR[i] ?? 5, ids[i]!,
    );
  }
  c.lib.db.run("UPDATE chapters SET audio_text_hash = 'doi' WHERE id = ?", ids[3]!);
  c.lib.db.run("UPDATE chapters SET fetch_state = 'bi-khoa' WHERE id = ?", ids[4]!);
  const asset = (kind: string, state = "san-sang") => c.lib.db.run("INSERT INTO assets (kind, name, state, added_at) VALUES (?, 'a', ?, 1)", kind, state).id;
  return { s, ids, v1: asset("video"), v2: asset("video"), snd: asset("sound"), row };
}
const mix = (o: object = {}) => ({ ...DEFAULT_MIX, ...o });

describe("videoPreview", () => {
  test("splits a range into ready, needAudio and skipped", async () => {
    const { s, ids } = await setup();
    const p = videoPreview(c.lib, s.slug, 1, 6);
    expect(p.ready.map((x) => x.position)).toEqual([1, 2, 3]);
    expect(p.needAudio.map((x) => [x.position, x.reason])).toEqual([[4, "audio lệch"], [6, "chưa có audio"]]);
    expect(p.skipped.map((x) => [x.position, x.reason])).toEqual([[5, "bị khoá"]]);
    expect(p.ready.map((x) => x.id)).toEqual(ids.slice(0, 3));
    expect(p.durationS).toBeCloseTo(10 + 20.5 + 30 + 2 * 1.5);
    expect(p.mix).toEqual(DEFAULT_MIX);
    expect(p.sameRangeJob).toBeNull();
  });

  test("a chapter whose .srt is missing needs audio (not ready) and blocks the job", async () => {
    const { s, v1 } = await setup();
    rmSync(join(c.lib.outDir(s.slug), "00002 - Khởi đầu.srt"));
    const p = videoPreview(c.lib, s.slug, 1, 3);
    expect(p.ready.map((x) => x.position)).toEqual([1, 3]);
    expect(p.needAudio.map((x) => [x.position, x.reason])).toEqual([[2, "thiếu phụ đề"]]);
    expect(p.skipped).toEqual([]);
    expect(() => createVideoJob(c.lib, s.slug, { from: 1, to: 3, mix: mix({ videos: [v1] }) })).toThrow("Còn 1 chương chưa có audio khớp.");
  });

  test("the saved mix loses assets that are gone or not ready", async () => {
    const { s, v1, v2, snd } = await setup();
    createVideoJob(c.lib, s.slug, { from: 1, to: 3, mix: mix({ videos: [v1, v2], sounds: [snd] }) });
    c.lib.db.run("DELETE FROM assets WHERE id = ?", v2);
    c.lib.db.run("UPDATE assets SET state = 'loi' WHERE id = ?", snd);
    expect(videoPreview(c.lib, s.slug, 1, 3).mix).toEqual(mix({ videos: [v1] }));
  });

  test("sameRangeJob names a waiting video job on the same range", async () => {
    const { s, v1 } = await setup();
    const { jobId } = createVideoJob(c.lib, s.slug, { from: 1, to: 3, mix: mix({ videos: [v1] }) });
    expect(videoPreview(c.lib, s.slug, 1, 3).sameRangeJob).toBe(jobId);
    expect(videoPreview(c.lib, s.slug, 1, 2).sameRangeJob).toBeNull();
    c.lib.cancelJob(jobId);
    expect(videoPreview(c.lib, s.slug, 1, 3).sameRangeJob).toBeNull();
  });
});

describe("createVideoJob", () => {
  test("is refused while a chapter needs audio", async () => {
    const { s, v1 } = await setup();
    expect(() => createVideoJob(c.lib, s.slug, { from: 1, to: 6, mix: mix({ videos: [v1] }) })).toThrow("Còn 2 chương chưa có audio khớp.");
    expect(() => createVideoJob(c.lib, s.slug, { from: 5, to: 5, mix: mix({ videos: [v1] }) })).toThrow("Không có chương nào có audio trong khoảng này.");
  });

  test("writes the job, video_jobs and video_mix together", async () => {
    const { s, ids, v1, snd } = await setup();
    const m = mix({ videos: [v1], sounds: [snd], voice: 120 });
    const { jobId } = createVideoJob(c.lib, s.slug, { from: 1, to: 3, mix: m });
    const j = c.lib.db.get("SELECT * FROM jobs WHERE id = ?", jobId)!;
    expect(j).toMatchObject({ kind: "video", status: "cho", closed: 1 });
    const v = c.lib.db.get("SELECT * FROM video_jobs WHERE job_id = ?", jobId)!;
    expect(JSON.parse(v.chapter_ids)).toEqual(ids.slice(0, 3));
    expect(v).toMatchObject({ from_pos: 1, to_pos: 3, total_ms: 63500 });
    expect(JSON.parse(c.lib.storyRow(s.slug).video_mix)).toEqual(m);
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM job_items")!.n).toBe(0);
  });

  test("rejects bad volumes, no video, and assets not ready, writing nothing", async () => {
    const { s, v1, snd } = await setup();
    const bad = (m: object, msg: string) => expect(() => createVideoJob(c.lib, s.slug, { from: 1, to: 3, mix: mix(m) })).toThrow(new InputError(msg));
    bad({ videos: [v1], voice: 205 }, "Âm lượng phải từ 0 đến 200.");
    bad({ videos: [v1], sound: 22 }, "Âm lượng phải từ 0 đến 200.");
    bad({ videos: [] }, "Cần ít nhất một video nguồn.");
    bad({ videos: [v1], sounds: [9999] }, "Tài nguyên #9999 chưa sẵn sàng.");
    bad({ videos: [snd] }, `Tài nguyên #${snd} chưa sẵn sàng.`);
    expect(c.lib.db.get("SELECT COUNT(*) AS n FROM jobs")!.n).toBe(0);
    expect(c.lib.storyRow(s.slug).video_mix).toBeNull();
  });
});

describe("video jobs in the job screens", () => {
  test("listJobs, jobPage and getJob show the scope; retry resets an errored job", async () => {
    const { s, v1 } = await setup();
    const { jobId } = createVideoJob(c.lib, s.slug, { from: 1, to: 3, mix: mix({ videos: [v1] }) });
    const page = c.lib.jobPage({ filter: "all", offset: 0 });
    expect(page.jobs[0]).toMatchObject({ id: jobId, kind: "video", scope: "Video · chương 1–3", stories: [{ slug: s.slug }] });
    expect(c.lib.listJobs()[0]).toMatchObject({ kind: "video", video: { fromPos: 1, toPos: 3, chapters: 3 } });
    expect(c.lib.getJob(jobId).items).toEqual([]);
    expect(() => c.lib.retryJob(jobId)).toThrow(InputError);
    c.lib.db.run("UPDATE jobs SET status = 'xong-co-loi', finished_at = 1 WHERE id = ?", jobId);
    c.lib.db.run("UPDATE video_jobs SET error = 'hỏng', progress_ms = 500 WHERE job_id = ?", jobId);
    c.lib.retryJob(jobId);
    expect(c.lib.db.get("SELECT status, finished_at FROM jobs WHERE id = ?", jobId)).toMatchObject({ status: "cho", finished_at: null });
    expect(c.lib.db.get("SELECT error, progress_ms FROM video_jobs WHERE job_id = ?", jobId)).toMatchObject({ error: null, progress_ms: 0 });
    expect(c.lib.jobItems(jobId, { filter: "all", page: 1, size: 50 }).scope).toBe("Video · chương 1–3");
  });
});

describe("videos list", () => {
  test("names avoid disk and table collisions", async () => {
    const { s, row } = await setup();
    expect(videoFileName(c.lib, row.id, s.slug, 1, 3)).toBe("Chương 00001–00003");
    mkdirSync(c.lib.videoDir(s.slug), { recursive: true });
    writeFileSync(join(c.lib.videoDir(s.slug), "Chương 00001–00003.mp4"), "x");
    expect(videoFileName(c.lib, row.id, s.slug, 1, 3)).toBe("Chương 00001–00003 (2)");
    c.lib.db.run("INSERT INTO videos (story_id, file, from_pos, to_pos, chapters, duration, created_at) VALUES (?, 'Chương 00001–00003 (2)', 1, 3, 3, 60, 1)", row.id);
    expect(videoFileName(c.lib, row.id, s.slug, 1, 3)).toBe("Chương 00001–00003 (3)");
    // A job between its two renames holds the name through its .part file.
    writeFileSync(join(c.lib.videoDir(s.slug), "Chương 00001–00003 (3).part.srt"), "x");
    expect(videoFileName(c.lib, row.id, s.slug, 1, 3)).toBe("Chương 00001–00003 (4)");
  });

  test("a hand-deleted file shows as missing and the row can be dropped", async () => {
    const { s, row } = await setup();
    mkdirSync(c.lib.videoDir(s.slug), { recursive: true });
    const add = (file: string, at: number) => c.lib.db.run("INSERT INTO videos (story_id, file, from_pos, to_pos, chapters, duration, created_at) VALUES (?, ?, 1, 3, 3, 60, ?)", row.id, file, at).id;
    const a = add("a", 1);
    const b = add("b", 2);
    writeFileSync(join(c.lib.videoDir(s.slug), "a.mp4"), "x");
    expect(listVideos(c.lib, s.slug).map((v) => [v.file, v.missing])).toEqual([["b", true], ["a", false]]);
    expect(() => dropVideo(c.lib, a)).toThrow(InputError);
    dropVideo(c.lib, b);
    expect(listVideos(c.lib, s.slug).map((v) => v.file)).toEqual(["a"]);
    rmSync(join(c.lib.videoDir(s.slug), "a.mp4"));
    expect(listVideos(c.lib, s.slug)[0]!.missing).toBe(true);
  });
});
