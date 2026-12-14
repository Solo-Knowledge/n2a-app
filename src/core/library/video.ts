// Composed videos (spec phase 7a, 4.2-4.3): range preview, the video job and the list of finished videos.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { CHAPTER_GAP_MS } from "../media/video";
import { InputError, NotFound } from "./errors";
import type { Library } from "./library";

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
    if (st.state === "co-audio") {
      ready.push(base);
      durationS += (ch.audio_duration as number | null) ?? 0;
    } else needAudio.push({ ...base, reason: st.state === "lech" ? "audio lệch" : "chưa có audio" });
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

export function createVideoJob(lib: Library, slug: string, o: { from: number; to: number; mix: VideoMix }): { jobId: number } {
  const { mix } = o;
  if (![mix.voice, mix.sound, mix.original].every(validVolume)) throw new InputError("Âm lượng phải từ 0 đến 200.");
  if (!Number.isInteger(o.from) || !Number.isInteger(o.to) || o.from > o.to) throw new InputError("Khoảng chương không hợp lệ.");
  if (mix.videos.length === 0) throw new InputError("Cần ít nhất một video nguồn.");
  return lib.db.tx(() => {
    for (const [kind, ids] of [["video", mix.videos], ["sound", mix.sounds]] as const) {
      for (const id of ids) {
        const a = lib.db.get("SELECT kind, state FROM assets WHERE id = ?", id);
        if (!a || a.kind !== kind || a.state !== "san-sang") throw new InputError(`Tài nguyên #${id} chưa sẵn sàng.`);
      }
    }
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
  const taken = (name: string) =>
    existsSync(join(lib.videoDir(slug), `${name}.mp4`)) ||
    existsSync(join(lib.videoDir(slug), `${name}.srt`)) ||
    lib.db.get("SELECT 1 FROM videos WHERE story_id = ? AND file = ?", storyId, name) !== undefined;
  let name = base;
  for (let n = 2; taken(name); n++) name = `${base} (${n})`;
  return name;
}
