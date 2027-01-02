// Composed videos (spec phase 7a, 4.2-4.3): range preview, the video job and the list of finished videos.
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { FfmpegTools } from "../media/ffmpeg";
import { chapterSpans, ffmetadata } from "../media/timeline";
import { CHAPTER_GAP_MS, renderMixPreview, renderVideo } from "../media/video";
import { concatSrt } from "../subtitles/srt";
import { type AssetKind, assetDir } from "./assets";
import { InputError, NotFound } from "./errors";
import { type Library, NOTE_NO_SRT } from "./library";
import type { Row } from "./store";
import type { QueueEvent } from "./worker";

export type VideoMix = { videos: number[]; sounds: number[]; voice: number; sound: number; original: number };
export const DEFAULT_MIX: VideoMix = { videos: [], sounds: [], voice: 100, sound: 25, original: 0 };
export type RangeChapter = { id: number; position: number; title: string; reason?: string };
export type VideoPreview = {
  ready: RangeChapter[];
  needAudio: RangeChapter[];
  skipped: RangeChapter[];
  durationS: number;
  mix: VideoMix;
  sameRangeJob: number | null;
};

const dash = "–";
const pad5 = (n: number) => String(n).padStart(5, "0");

function savedMix(lib: Library, story: Record<string, any>): VideoMix {
  let raw: Partial<VideoMix> = {};
  try {
    raw = story.video_mix ? JSON.parse(story.video_mix as string) : {};
  } catch {
    raw = {};
  }
  const ready = (kind: string, ids: unknown): number[] => {
    if (!Array.isArray(ids)) return [];
    const ok = new Set(lib.db.all("SELECT id FROM assets WHERE kind = ? AND state = 'san-sang'", kind).map((r) => r.id as number));
    return ids.filter((i): i is number => typeof i === "number" && ok.has(i));
  };
  const vol = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
  if (!story.video_mix) return { ...DEFAULT_MIX, videos: [], sounds: [] };
  return {
    videos: ready("video", raw.videos),
    sounds: ready("sound", raw.sounds),
    voice: vol(raw.voice, DEFAULT_MIX.voice),
    sound: vol(raw.sound, DEFAULT_MIX.sound),
    original: vol(raw.original, DEFAULT_MIX.original),
  };
}

/** The one classification both the preview and `createVideoJob` use. */
function classify(lib: Library, slug: string, from: number, to: number) {
  const story = lib.storyRow(slug);
  const defaults = lib.settingsRow();
  const ready: RangeChapter[] = [];
  const needAudio: RangeChapter[] = [];
  const skipped: RangeChapter[] = [];
  let durationS = 0;
  const rows = lib.db.all("SELECT * FROM chapters WHERE story_id = ? AND position BETWEEN ? AND ? ORDER BY position", story.id, from, to);
  const active = new Set<string>();
  const keys = new Map<string, string | null>();
  for (const ch of rows) {
    const base = { id: ch.id as number, position: ch.position as number, title: ch.title as string };
    if (ch.fetch_state !== null && ch.fetch_state !== undefined) {
      const reason = ch.gone_at != null ? "không còn ở nguồn" : ch.fetch_state === "bi-khoa" ? "bị khoá" : ch.fetch_state === "loi-tai" ? "lỗi tải" : "chưa tải";
      skipped.push({ ...base, reason });
      continue;
    }
    const st = lib.chapterStatus(ch, story, defaults, active, keys);
    // Same rule as `recheck`: the job needs the .srt too. chapterStatus already looked (note NOTE_NO_SRT); the dialog's
    // "Tạo audio" makes a job from these ids, which re-renders a co-audio chapter, so it goes to needAudio.
    const noSrt = st.state === "co-audio" && st.notes.includes(NOTE_NO_SRT);
    if (st.state === "co-audio" && !noSrt) {
      ready.push(base);
      durationS += (ch.audio_duration as number | null) ?? 0;
    } else needAudio.push({ ...base, reason: noSrt ? NOTE_NO_SRT : st.state === "lech" ? "audio lệch" : "chưa có audio" });
  }
  if (ready.length > 1) durationS += ((ready.length - 1) * CHAPTER_GAP_MS) / 1000;
  return { story, ready, needAudio, skipped, durationS };
}

export function videoPreview(lib: Library, slug: string, from: number, to: number): VideoPreview {
  const c = classify(lib, slug, from, to);
  const same = lib.db.get(
    `SELECT v.job_id FROM video_jobs v JOIN jobs j ON j.id = v.job_id
     WHERE v.story_id = ? AND v.from_pos = ? AND v.to_pos = ? AND j.status IN ('cho','dang-chay','tam-dung') ORDER BY v.job_id LIMIT 1`,
    c.story.id, from, to,
  );
  return {
    ready: c.ready,
    needAudio: c.needAudio,
    skipped: c.skipped,
    durationS: c.durationS,
    mix: savedMix(lib, c.story),
    sameRangeJob: same ? (same.job_id as number) : null,
  };
}

const validVolume = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 200 && v % 5 === 0;

const checkVolume = (mix: VideoMix) => {
  if (![mix.voice, mix.sound, mix.original].every(validVolume)) throw new InputError("Âm lượng phải từ 0 đến 200.");
};

const checkAssets = (lib: Library, mix: VideoMix) => {
  for (const [kind, ids] of [["video", mix.videos], ["sound", mix.sounds]] as const) {
    for (const id of ids) {
      const a = lib.db.get("SELECT kind, state FROM assets WHERE id = ?", id);
      if (!a || a.kind !== kind || a.state !== "san-sang") throw new InputError(`Tài nguyên #${id} chưa sẵn sàng.`);
    }
  }
};

/** The checks of a mix that the job and the preview share: volumes first, then every asset ready. */
function checkMix(lib: Library, mix: VideoMix): void {
  checkVolume(mix);
  checkAssets(lib, mix);
}

export function createVideoJob(lib: Library, slug: string, o: { from: number; to: number; mix: VideoMix }): { jobId: number } {
  const { mix } = o;
  checkVolume(mix);
  if (!Number.isInteger(o.from) || !Number.isInteger(o.to) || o.from > o.to) throw new InputError("Khoảng chương không hợp lệ.");
  if (mix.videos.length === 0) throw new InputError("Cần ít nhất một video nguồn.");
  return lib.db.tx(() => {
    checkAssets(lib, mix);
    const c = classify(lib, slug, o.from, o.to);
    if (c.needAudio.length > 0) throw new InputError(`Còn ${c.needAudio.length} chương chưa có audio khớp.`);
    if (c.ready.length === 0) throw new InputError("Không có chương nào có audio trong khoảng này.");
    const stored = { videos: mix.videos, sounds: mix.sounds, voice: mix.voice, sound: mix.sound, original: mix.original };
    const json = JSON.stringify(stored);
    const jobId = lib.newJob("video");
    lib.db.run(
      "INSERT INTO video_jobs (job_id, story_id, from_pos, to_pos, chapter_ids, mix, total_ms) VALUES (?, ?, ?, ?, ?, ?, ?)",
      jobId, c.story.id, o.from, o.to, JSON.stringify(c.ready.map((r) => r.id)), json, Math.round(c.durationS * 1000),
    );
    lib.db.run("UPDATE stories SET video_mix = ? WHERE id = ?", json, c.story.id);
    return { jobId };
  });
}

/**
 * A 30 s mp3 of the mix over the start of the first chapter in the range that has audio. No job, no row, no event:
 * the chapter's mp3 is copied into `.work/preview-<uuid>/` (an open file would block the worker's renames on Windows),
 * and the folder goes away in every case. A crash leaves it for `sweepWork`.
 */
export async function previewMix(
  lib: Library,
  slug: string,
  o: { from: number; to: number; mix: VideoMix },
  p: { tools: FfmpegTools; signal?: AbortSignal },
): Promise<{ data: Buffer; position: number; title: string }> {
  const { mix } = o;
  checkMix(lib, mix);
  if (!Number.isInteger(o.from) || !Number.isInteger(o.to) || o.from > o.to) throw new InputError("Khoảng chương không hợp lệ.");
  // Chapters that still need audio do not block a preview: it only needs the first one that has it.
  const c = classify(lib, slug, o.from, o.to);
  const first = c.ready[0];
  if (!first) throw new InputError("Không có chương nào có audio trong khoảng này.");
  const ch = lib.db.get("SELECT audio_file, audio_duration FROM chapters WHERE id = ?", first.id)!;
  const layers: Record<AssetKind, Layer[]> = { video: [], sound: [] };
  for (const [kind, ids] of [["video", mix.videos], ["sound", mix.sounds]] as const) {
    for (const id of ids) {
      const a = lib.db.get("SELECT name, file, duration FROM assets WHERE id = ?", id)!;
      const path = a.file ? join(assetDir(lib, kind), a.file as string) : "";
      if (!path || !existsSync(path)) throw new InputError(`Không tìm thấy file của tài nguyên "${a.name}".`);
      layers[kind].push({ path, durationS: a.duration as number });
    }
  }
  const work = join(lib.root, ".work", `preview-${randomUUID()}`);
  await mkdir(work, { recursive: true });
  try {
    try {
      await copyFile(join(lib.outDir(c.story.slug as string), `${ch.audio_file}.mp3`), join(work, "c.mp3"));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new InputError(`Không tìm thấy file audio của chương ${first.position}.`);
      throw e;
    }
    const data = await renderMixPreview(
      p.tools,
      {
        workDir: work,
        chapter: { file: "c.mp3", durationMs: Math.round((ch.audio_duration as number) * 1000) },
        videos: layers.video,
        sounds: layers.sound,
        volume: { voice: mix.voice, sound: mix.sound, original: mix.original },
      },
      p.signal,
    );
    return { data, position: first.position, title: first.title };
  } finally {
    await rm(work, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
  }
}

export type VideoItem = { id: number; file: string; fromPos: number; toPos: number; chapters: number; durationS: number; createdAt: number; missing: boolean };

export function listVideos(lib: Library, slug: string): VideoItem[] {
  const story = lib.storyRow(slug);
  return lib.db.all("SELECT * FROM videos WHERE story_id = ? ORDER BY created_at DESC, id DESC", story.id).map((r) => ({
    id: r.id as number,
    file: r.file as string,
    fromPos: r.from_pos as number,
    toPos: r.to_pos as number,
    chapters: r.chapters as number,
    durationS: r.duration as number,
    createdAt: r.created_at as number,
    missing: !existsSync(join(lib.videoDir(story.slug as string), `${r.file}.mp4`)),
  }));
}

/** Drops the row of a video whose file the user deleted by hand. */
export function dropVideo(lib: Library, id: number): void {
  const r = lib.db.get("SELECT v.*, s.slug FROM videos v JOIN stories s ON s.id = v.story_id WHERE v.id = ?", id);
  if (!r) throw new NotFound("Không tìm thấy video.");
  if (existsSync(join(lib.videoDir(r.slug as string), `${r.file}.mp4`))) throw new InputError("Video vẫn còn file, không thể bỏ khỏi danh sách.");
  lib.db.run("DELETE FROM videos WHERE id = ?", id);
}

/** A name nobody uses yet in the story's video/ folder and in the `videos` table. */
export function videoFileName(lib: Library, storyId: number, slug: string, from: number, to: number): string {
  const base = `Chương ${pad5(from)}${dash}${pad5(to)}`;
  // `.part.*` too: a job between its two renames holds the name, so no other job may pick it.
  const taken = (name: string) =>
    ["mp4", "srt", "part.mp4", "part.srt"].some((ext) => existsSync(join(lib.videoDir(slug), `${name}.${ext}`))) ||
    lib.db.get("SELECT 1 FROM videos WHERE story_id = ? AND file = ?", storyId, name) !== undefined;
  let name = base;
  for (let n = 2; taken(name); n++) name = `${base} (${n})`;
  return name;
}

// ---- the video job (spec 4.4), run by the worker ----

/** What a video job records when its story was deleted: it ends `xong`, nothing is published. */
export const STORY_DELETED_NOTE = "truyện đã bị xoá";

/** Ends a running video job whose story is gone: `xong` with the note in `video_jobs.error`. A job no longer running is left as it is. */
export function endVideoJobStoryDeleted(lib: Library, jobId: number): void {
  lib.db.tx(() => {
    if (lib.db.run("UPDATE jobs SET status = 'xong', finished_at = ? WHERE id = ? AND status = 'dang-chay'", lib.now(), jobId).changes === 0) return;
    lib.db.run("UPDATE video_jobs SET error = ?, progress_ms = 0 WHERE job_id = ?", STORY_DELETED_NOTE, jobId);
  });
}

/** The folder a video job works in; removed when the job ends, and by `sweepWork` when its job is not running. */
export const videoWorkDir = (lib: Library, jobId: number) => join(lib.root, ".work", `video-${jobId}`);

type Layer = { path: string; durationS: number };

/** Step 1: every rule of 4.3 again, from the DB and the disk. Problems are listed, never skipped. */
function recheck(lib: Library, vj: Row, story: Row) {
  const { db } = lib;
  const problems: string[] = [];
  const defaults = lib.settingsRow();
  const active = new Set<string>();
  const keys = new Map<string, string | null>();
  const chapters: Row[] = [];
  let deleted = 0;
  for (const id of JSON.parse(vj.chapter_ids as string) as number[]) {
    const ch = db.get("SELECT * FROM chapters WHERE id = ? AND story_id = ?", id, story.id);
    if (!ch) {
      deleted++;
      continue;
    }
    const label = `chương ${ch.position}`;
    if (ch.fetch_state !== null && ch.fetch_state !== undefined) problems.push(`${label} không còn nội dung`);
    else if (lib.chapterStatus(ch, story, defaults, active, keys).state !== "co-audio") problems.push(`${label} không còn audio khớp`);
    else if (!existsSync(join(lib.outDir(story.slug as string), `${ch.audio_file}.srt`))) problems.push(`${label} thiếu file phụ đề`);
    else chapters.push(ch);
  }
  if (deleted > 0) problems.push(`${deleted} chương đã bị xoá`);
  const mix = JSON.parse(vj.mix as string) as VideoMix;
  const layers: Record<AssetKind, Layer[]> = { video: [], sound: [] };
  for (const [kind, ids] of [["video", mix.videos], ["sound", mix.sounds]] as const) {
    for (const id of ids) {
      const a = db.get("SELECT * FROM assets WHERE id = ?", id);
      if (!a || a.kind !== kind || a.state !== "san-sang" || !a.file) {
        problems.push(a ? `tài nguyên "${a.name}" chưa sẵn sàng` : `tài nguyên #${id} đã bị xoá`);
        continue;
      }
      const path = join(assetDir(lib, kind), a.file as string);
      if (!existsSync(path)) problems.push(`không tìm thấy file của tài nguyên "${a.name}"`);
      else layers[kind].push({ path, durationS: a.duration as number });
    }
  }
  return { problems, chapters, mix, videos: layers.video, sounds: layers.sound };
}

const sentence = (parts: string[]) => {
  const text = parts.join("; ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
};

/**
 * Runs one video job (spec 4.4, steps 1-8). Every end is written to the DB here: `xong`, `xong-co-loi` with
 * `video_jobs.error`, or `xong` with STORY_DELETED_NOTE. An abort throws `signal.reason` and leaves the job's
 * status to the worker (pause, interrupt, cancel). `.work/video-<jobId>` is removed in every case.
 */
export async function runVideoJob(
  lib: Library,
  jobId: number,
  o: { tools: FfmpegTools; signal: AbortSignal; owns: () => boolean; emit: (e: QueueEvent) => void },
): Promise<"done" | "failed" | "lost"> {
  const { db } = lib;
  const work = videoWorkDir(lib, jobId);
  const published: string[] = [];
  let lost = false;
  const fail = (message: string): "failed" | "lost" => {
    // Another worker holds the job now (still dang-chay): its status is not ours to write.
    if (!o.owns()) {
      lost = true;
      return "lost";
    }
    // A job cancelled or paused meanwhile keeps its status and gets neither the error nor a notification.
    const marked = db.tx(() => {
      if (db.run("UPDATE jobs SET status = 'xong-co-loi', finished_at = ? WHERE id = ? AND status = 'dang-chay'", lib.now(), jobId).changes === 0) return false;
      db.run("UPDATE video_jobs SET error = ?, progress_ms = 0 WHERE job_id = ?", message, jobId);
      return true;
    });
    if (marked) o.emit({ event: "video-failed", jobId, error: message });
    return "failed";
  };
  /** Ends the job as "story deleted", unless the lock is gone: then the job belongs to another worker. */
  const endDeleted = (): "done" | "lost" => {
    if (!o.owns()) {
      lost = true;
      return "lost";
    }
    endVideoJobStoryDeleted(lib, jobId);
    return "done";
  };
  const storyOf = () => {
    const v = db.get("SELECT story_id FROM video_jobs WHERE job_id = ?", jobId);
    return v && v.story_id !== null ? db.get("SELECT * FROM stories WHERE id = ?", v.story_id) : undefined;
  };
  const dropPublished = async () => {
    for (const p of published.splice(0)) await rm(p, { force: true }).catch(() => {});
  };
  try {
    const vj = db.get("SELECT * FROM video_jobs WHERE job_id = ?", jobId);
    if (!vj) return fail("Không tìm thấy thông tin của job video.");
    const story = storyOf();
    if (!story) return endDeleted();
    db.run("UPDATE video_jobs SET progress_ms = 0, error = NULL WHERE job_id = ?", jobId);

    // 1. Check again.
    const check = recheck(lib, vj, story);
    if (check.problems.length > 0) return fail(sentence(check.problems));
    o.emit({ event: "video-started", jobId, story: story.name as string });

    // 2. Snapshot the inputs: renaming or re-rendering a chapter from now on does not touch this job.
    await rm(work, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    await mkdir(work, { recursive: true });
    const out = lib.outDir(story.slug as string);
    const srts: string[] = [];
    const files: { file: string; durationMs: number; title: string }[] = [];
    for (const [i, ch] of check.chapters.entries()) {
      const base = `c${String(i + 1).padStart(4, "0")}`;
      await copyFile(join(out, `${ch.audio_file}.mp3`), join(work, `${base}.mp3`));
      await copyFile(join(out, `${ch.audio_file}.srt`), join(work, `${base}.srt`));
      srts.push(await readFile(join(work, `${base}.srt`), "utf8"));
      files.push({ file: `${base}.mp3`, durationMs: Math.round((ch.audio_duration as number) * 1000), title: ch.title as string });
      o.signal.throwIfAborted();
    }

    // 3. Chapter marks and the joined subtitles, computed from the lengths.
    const { spans, totalMs } = chapterSpans(files.map((f) => ({ title: f.title, durationMs: f.durationMs })));
    await writeFile(join(work, "out.part.srt"), concatSrt(srts.map((srt, i) => ({ srt, offsetMs: spans[i]!.startMs }))));
    db.run("UPDATE video_jobs SET total_ms = ? WHERE job_id = ?", totalMs, jobId);

    // 4-6. Loop lists, parallel audio parts then one copy run, the output check (all in renderVideo).
    let lastWrite = Number.NEGATIVE_INFINITY;
    const result = await renderVideo(
      o.tools,
      {
        workDir: work,
        chapters: files.map((f) => ({ file: f.file, durationMs: f.durationMs })),
        videos: check.videos,
        sounds: check.sounds,
        volume: { voice: check.mix.voice, sound: check.mix.sound, original: check.mix.original },
        ffmeta: ffmetadata(spans),
        totalMs,
        output: join(work, "out.part.mp4"),
      },
      {
        onProgress: (doneMs) => {
          const done = Math.round(doneMs);
          o.emit({ event: "video-progress", jobId, doneMs: done, totalMs });
          if (lib.now() - lastWrite >= 1000) {
            lastWrite = lib.now();
            db.run("UPDATE video_jobs SET progress_ms = ? WHERE job_id = ?", done, jobId);
          }
        },
      },
      o.signal,
    );

    // 7. Publish: out.part.* → video/<name>.part.* → video/<name>.*, then one guarded transaction.
    if (!o.owns()) {
      lost = true;
      return "lost";
    }
    o.signal.throwIfAborted();
    if (!storyOf()) return endDeleted();
    const name = videoFileName(lib, story.id as number, story.slug as string, vj.from_pos as number, vj.to_pos as number);
    const dir = lib.videoDir(story.slug as string);
    await mkdir(dir, { recursive: true });
    for (const ext of ["mp4", "srt"]) {
      const part = join(dir, `${name}.part.${ext}`);
      published.push(part);
      await lib.doRename(join(work, `out.part.${ext}`), part);
    }
    for (const ext of ["mp4", "srt"]) {
      const final = join(dir, `${name}.${ext}`);
      published.push(final);
      await lib.doRename(join(dir, `${name}.part.${ext}`), final);
    }
    const outcome = db.tx(() => {
      if (!o.owns()) return "lost" as const;
      if (!storyOf()) return "deleted" as const;
      if (db.get("SELECT status FROM jobs WHERE id = ?", jobId)?.status !== "dang-chay") return "stopped" as const;
      const videoId = db.run(
        "INSERT INTO videos (story_id, file, from_pos, to_pos, chapters, duration, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        story.id, name, vj.from_pos, vj.to_pos, result.chapters, result.durationS, lib.now(),
      ).id;
      db.run("UPDATE video_jobs SET video_id = ?, progress_ms = total_ms, error = NULL WHERE job_id = ?", videoId, jobId);
      db.run("UPDATE jobs SET status = 'xong', finished_at = ? WHERE id = ?", lib.now(), jobId);
      return "ok" as const;
    });
    if (outcome !== "ok") {
      // Nothing recorded: the files must not stay behind either.
      await dropPublished();
      if (outcome === "deleted") endVideoJobStoryDeleted(lib, jobId);
      if (outcome === "lost") {
        lost = true;
        return "lost";
      }
      return "done";
    }
    published.length = 0;
    o.emit({ event: "video-done", jobId, file: `${name}.mp4` });
    return "done";
  } catch (e) {
    await dropPublished();
    if (o.signal.aborted) throw o.signal.reason;
    if (!storyOf()) return endDeleted();
    return fail((e as Error).message || String(e));
  } finally {
    // 8. Clean up, whatever happened, except after a lost lock: the new owner may use it; sweepWork cleans it later.
    if (!lost) await rm(work, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
  }
}
