// The queue worker: one per library, guarded by a lock row (spec 3.7).
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { FfmpegTools } from "../media/ffmpeg";
import { cacheIdentity, convert, type ConvertOptions } from "../pipeline";
import { synthesisSettings, type TTSProvider } from "../providers/base";
import { getProvider } from "../providers/index";
import { readTtsLimit } from "../providers/limits-config";
import type { TtsLimit } from "../providers/limits";
import { TtsGate, ttsHistoryFile } from "../providers/rate-gate";
import { readPauses } from "../providers/pauses";
import type { Pauses } from "../media/pauses";
import { Busy } from "./errors";
import { chapterFileName } from "./naming";
import { contentHash, type Library } from "./library";
import { isScanned, MAX_ATTEMPTS, scanChapter } from "./text-rules";
import type { Row } from "./store";
import { endVideoJobStoryDeleted, runVideoJob } from "./video";

export type QueueEvent =
  | { event: "job-started"; jobId: number; chapters: number }
  | { event: "chapter-started"; jobId: number; chapterId: number; title: string }
  | { event: "progress"; jobId: number; chapterId: number; done: number; total: number }
  | { event: "chapter-done"; jobId: number; chapterId: number; file: string; durationS: number }
  | { event: "chapter-failed"; jobId: number; chapterId: number; error: string }
  /** `until` is when the provider's rate limit lets the next call go; null = no longer waiting. */
  | { event: "limit-wait"; jobId: number; chapterId: number; provider: string; until: number | null }
  | { event: "job-done"; jobId: number; status: "xong" | "xong-co-loi" }
  | { event: "queue-paused"; reason: string }
  | { event: "video-started"; jobId: number; story: string }
  | { event: "video-progress"; jobId: number; doneMs: number; totalMs: number }
  | { event: "video-done"; jobId: number; file: string }
  | { event: "video-failed"; jobId: number; error: string }
  | ({ event: "stopped" } & RunSummary);

export type RunSummary = {
  done: number;
  failed: number;
  jobs: number;
  paused: boolean;
  /** `"tay"` (paused by hand), or the name of the provider whose service looked blocked. */
  pauseReason: string | null;
  /** The queue was stopped during this run because a TTS service looks blocked (the name is historical: it is in the JSON contract). */
  edgeBlocked: boolean;
  interrupted: boolean;
  lostLock: boolean;
};

export type RunOptions = {
  /** Plays every provider (tests, N2A_PROVIDER=fake). Each chapter still records the provider it was meant for. */
  provider?: TTSProvider;
  /**
   * Builds the provider a chapter needs, by name, once per chapter: keys saved a moment ago apply at once.
   * Used when `provider` is absent. Default: `getProvider`, which reads the keys in config.json.
   */
  providerFor?: (name: string) => TTSProvider;
  /** The pause levels a chapter of this provider is merged with, read at the start of each chapter. Default: `readPauses`. */
  pausesFor?: (providerId: string) => Pauses | null;
  tools: FfmpegTools;
  signal?: AbortSignal;
  onEvent?: (e: QueueEvent) => void;
  processName?: "app" | "other";
  /** Defaults: heartbeat 10 s, lock stale after 60 s, state poll 1 s. Tests shorten them. */
  heartbeatMs?: number;
  staleMs?: number;
  pollMs?: number;
  /** The TTS limit of a provider, read again at every call. Default: `readTtsLimit`. */
  limitFor?: (providerId: string) => TtsLimit;
  /** Tests only. Default: a new gate on `ttsHistoryFile()`, owned by this run (only the worker process runs `runQueue`). */
  gate?: TtsGate;
  /** Passed to the pipeline (tests set backoffMs: 0). */
  convert?: Partial<ConvertOptions>;
};

const EDGE_LIMIT = 2;

/** Linux: the process start time from /proc, so a reused pid is not mistaken for the old owner. Elsewhere null. */
export function processStartId(pid: number): string | null {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19] ?? null;
  } catch {
    return null;
  }
}

function processAlive(pid: number, startId: string | null): boolean {
  try {
    process.kill(pid, 0);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EPERM") return false;
  }
  const now = processStartId(pid);
  return !(startId !== null && now !== null && startId !== now);
}

type Stop = "pause" | "blocked" | "cancel" | "deleted" | "lost" | "interrupt";

export async function runQueue(lib: Library, o: RunOptions): Promise<RunSummary> {
  const { db } = lib;
  const token = randomUUID();
  const staleMs = o.staleMs ?? 60_000;
  const summary: RunSummary = { done: 0, failed: 0, jobs: 0, paused: false, pauseReason: null, edgeBlocked: false, interrupted: false, lostLock: false };
  const emit = (e: QueueEvent) => o.onEvent?.(e);
  const finish = (): RunSummary => {
    emit({ event: "stopped", ...summary });
    return summary;
  };

  const initial = lib.settingsRow();
  if (initial.queue_paused) {
    summary.paused = true;
    summary.pauseReason = initial.pause_reason;
    return finish();
  }

  // ---- lock ----
  db.tx(() => {
    const w = db.get("SELECT * FROM worker WHERE id = 1");
    if (w && w.token !== token) {
      const stale = lib.now() - w.heartbeat_at > staleMs;
      if (!stale && processAlive(w.pid, w.start_id)) {
        const since = new Date(w.started_at).toISOString();
        throw new Busy(`Worker khác đang chạy (${w.name}, pid ${w.pid}, từ ${since}).`);
      }
    }
    db.run("DELETE FROM worker WHERE id = 1");
    db.run(
      "INSERT INTO worker (id, token, pid, start_id, name, started_at, heartbeat_at) VALUES (1, ?, ?, ?, ?, ?, ?)",
      token, process.pid, processStartId(process.pid), o.processName ?? lib.opts.processName ?? "app", lib.now(), lib.now(),
    );
  });
  const limitFor = o.limitFor ?? ((id: string) => readTtsLimit(id));
  const gate = o.gate ?? new TtsGate({ limitOf: limitFor, file: ttsHistoryFile() });
  let counter = 0; // consecutive chunks that failed for good after all retries, across chapters of one provider
  let counterProvider: string | null = null;
  let blockedBy: string | null = null; // the provider whose chunks tripped the counter
  const owns = () => db.get("SELECT 1 FROM worker WHERE id = 1 AND token = ?", token) !== undefined;
  const heartbeat = () => db.run("UPDATE worker SET heartbeat_at = ? WHERE id = 1 AND token = ?", lib.now(), token).changes > 0;

  try {
    // A dead worker may have left a chapter or a job half done: start from a clean state.
    db.tx(() => {
      db.run("UPDATE job_items SET status = 'cho' WHERE status = 'dang-lam'");
      for (const j of db.all("SELECT id FROM jobs WHERE status = 'dang-chay'")) requeueHead(j.id);
    });
    await lib.retryPending();

    let announcedJob = -1;
    for (;;) {
      if (o.signal?.aborted) {
        summary.interrupted = true;
        break;
      }
      const st = lib.settingsRow();
      if (st.queue_paused) {
        summary.paused = true;
        summary.pauseReason = st.pause_reason;
        break;
      }
      const job = db.get(
        `SELECT * FROM jobs WHERE status IN ('cho','dang-chay','tam-dung')
         ORDER BY CASE status WHEN 'cho' THEN 1 ELSE 0 END, queue_order, id LIMIT 1`,
      );
      if (!job) break;
      if (job.status !== "dang-chay" || announcedJob !== job.id) {
        db.run("UPDATE jobs SET status = 'dang-chay', closed = 1, started_at = COALESCE(started_at, ?) WHERE id = ?", lib.now(), job.id);
        if (announcedJob !== job.id) {
          announcedJob = job.id;
          summary.jobs++;
          // A video job has no chapters of its own: it announces itself with video-started.
          if (job.kind !== "video") emit({ event: "job-started", jobId: job.id, chapters: db.get("SELECT COUNT(*) AS n FROM job_items WHERE job_id = ? AND status = 'cho'", job.id)!.n });
        }
      }
      // Before the job_items lookup: a video job has none and would otherwise be finished at once.
      if (job.kind === "video") {
        const r = await runVideo(job.id);
        if (r === "lost") {
          summary.lostLock = true;
          return finish();
        } else if (r === "interrupt") {
          summary.interrupted = true;
          break;
        } else if (r === "pause") {
          summary.paused = true;
          summary.pauseReason = "tay";
          emit({ event: "queue-paused", reason: summary.pauseReason });
          break;
        }
        continue;
      }
      const item = db.get(
        `SELECT ji.id AS item_id, ji.chapter_id FROM job_items ji JOIN chapters c ON c.id = ji.chapter_id JOIN stories s ON s.id = c.story_id
         WHERE ji.job_id = ? AND ji.status = 'cho' ORDER BY s.sort_order, s.id, c.position LIMIT 1`,
        job.id,
      );
      if (!item) {
        const failed = db.get("SELECT COUNT(*) AS n FROM job_items WHERE job_id = ? AND status = 'loi'", job.id)!.n > 0;
        const status = failed ? "xong-co-loi" : "xong";
        db.run("UPDATE jobs SET status = ?, finished_at = ? WHERE id = ? AND status = 'dang-chay'", status, lib.now(), job.id);
        lib.pruneHistory();
        emit({ event: "job-done", jobId: job.id, status });
        continue;
      }

      const r = await runChapter(job.id, item.item_id, item.chapter_id);
      if (r === "done") summary.done++;
      else if (r === "failed") summary.failed++;
      else if (r === "lost") {
        summary.lostLock = true;
        return finish();
      } else if (r === "interrupt") {
        summary.interrupted = true;
        break;
      } else if (r === "pause" || r === "blocked") {
        summary.paused = true;
        summary.pauseReason = r === "blocked" ? (blockedBy ?? "edge") : "tay";
        summary.edgeBlocked = r === "blocked";
        emit({ event: "queue-paused", reason: summary.pauseReason });
        break;
      }
    }
    return finish();
  } finally {
    // Before the lock is free: the next worker reads this file when it starts. `flush` never throws.
    await gate.flush();
    if (owns()) db.run("DELETE FROM worker WHERE id = 1 AND token = ?", token);
  }

  /** The job goes back to the head of the queue, as if it had not started. */
  function requeueHead(jobId: number): void {
    const min = db.get("SELECT COALESCE(MIN(queue_order), 0) - 1 AS n FROM jobs")!.n as number;
    db.run("UPDATE jobs SET status = 'cho', queue_order = ? WHERE id = ?", min, jobId);
  }

  async function runChapter(jobId: number, itemId: number, chapterId: number): Promise<"done" | "failed" | Stop | "skipped"> {
    // Everything the chapter needs is read now, not when the job was created (spec 3.6).
    const take = () =>
      db.tx(() => {
        const ch = db.get("SELECT * FROM chapters WHERE id = ?", chapterId);
        if (!ch) return undefined;
        const story = db.get("SELECT * FROM stories WHERE id = ?", ch.story_id)!;
        db.run("UPDATE job_items SET status = 'dang-lam', progress_done = 0, progress_total = 0, error = NULL WHERE id = ?", itemId);
        const scanned = ch.fetch_state !== null || isScanned(lib, ch, story);
        return { ch, story, eff: lib.effective(story, lib.settingsRow()), speech: lib.speechReader(chapterId), scanned };
      });
    // The rules must be applied to this very text before the audio is made; a failed scan shows up as a read error below.
    let snap = take();
    for (let k = 0; k < MAX_ATTEMPTS && snap && !snap.scanned; k++) {
      await scanChapter(lib, chapterId).catch(() => {});
      snap = take();
    }
    if (!snap) {
      db.run("UPDATE job_items SET status = 'bo-qua', note = 'chương đã bị xoá' WHERE id = ?", itemId);
      return "skipped";
    }
    const { ch, story, eff, speech } = snap;
    // A run of failures says something about one service; another provider starts from zero.
    if (counterProvider !== eff.provider) {
      counterProvider = eff.provider;
      counter = 0;
    }
    if (ch.fetch_state !== null && ch.fetch_state !== undefined) {
      // A rare race (the chapter lost its text after the job was made): fail this item, not the queue.
      const message = "Chương chưa có nội dung.";
      db.run("UPDATE job_items SET status = 'loi', error = ? WHERE id = ?", message, itemId);
      emit({ event: "chapter-failed", jobId, chapterId, error: message });
      return "failed";
    }
    emit({ event: "chapter-started", jobId, chapterId, title: ch.title });

    const ctl = new AbortController();
    let stop: Stop | null = null;
    const halt = (why: Stop) => {
      if (stop === null) {
        stop = why;
        ctl.abort();
      }
    };
    const onAbort = () => halt("interrupt");
    o.signal?.addEventListener("abort", onAbort, { once: true });
    const watcher = watch(jobId, itemId, halt);

    let lastProgress = 0;
    const work = lib.workDir(chapterId);
    try {
      // Inside the try on purpose: a provider with no key fails this chapter, not the queue.
      const provider = o.provider ?? (o.providerFor ?? ((name: string) => getProvider(name)))(eff.provider);
      await mkdir(work, { recursive: true });
      lib.noteWorkStart(chapterId, { textHash: contentHash(ch), ...eff, cacheKey: cacheIdentity(provider) });
      const result = await convert(
        lib.textPath(story.slug, chapterId),
        join(work, "audio.mp3"),
        provider,
        synthesisSettings(eff.voice, { rate: eff.rate }),
        {
          maxRetries: 3,
          keepWork: true,
          speech,
          onVoiceReady: () => lib.noteVoiceReady(chapterId),
          pauses: (o.pausesFor ?? ((id: string) => readPauses(id)))(eff.provider),
          concurrency: () => limitFor(eff.provider).parallel,
          beforeCall: (s) => gate.wait(eff.provider, s, (until) => emit({ event: "limit-wait", jobId, chapterId, provider: eff.provider, until })),
          ...o.convert,
          tools: o.tools,
          cwd: lib.root,
          workRoot: work,
          signal: ctl.signal,
          onProgress: (d, t) => {
            emit({ event: "progress", jobId, chapterId, done: d, total: t });
            if (lib.now() - lastProgress >= 1000 || d === t) {
              lastProgress = lib.now();
              db.run("UPDATE job_items SET progress_done = ?, progress_total = ? WHERE id = ?", d, t, itemId);
            }
          },
          onChunkResult: (outcome) => {
            if (stop !== null) return;
            if (outcome === "ok") counter = 0;
            else if (outcome === "transient" && ++counter >= EDGE_LIMIT) {
              // The chapter's provider, not the object's name: with one provider playing all, this is still the one meant.
              blockedBy = eff.provider;
              db.run("UPDATE settings SET queue_paused = 1, pause_reason = ? WHERE id = 1", eff.provider);
              halt("blocked");
            }
          },
        },
      );
      if (stop !== null) throw ctl.signal.reason;
      if (!owns()) return "lost";
      const out = await publish(story, ch, itemId, jobId, result.output, result.subtitles, eff, result.durationS, result.workDir);
      if (out === "lost") return "lost";
      return "done";
    } catch (e) {
      const why = stop as Stop | null;
      if (why === "lost") return "lost";
      if (why !== null || o.signal?.aborted) {
        const reason: Stop = why ?? "interrupt";
        if (reason === "pause" || reason === "blocked") {
          db.run("UPDATE job_items SET status = 'cho' WHERE id = ? AND status = 'dang-lam'", itemId);
          db.run("UPDATE jobs SET status = 'tam-dung' WHERE id = ? AND status = 'dang-chay'", jobId);
        } else if (reason === "interrupt") {
          db.run("UPDATE job_items SET status = 'cho' WHERE id = ? AND status = 'dang-lam'", itemId);
          requeueHead(jobId);
        } else if (reason === "cancel") {
          db.run("UPDATE job_items SET status = 'cho' WHERE id = ? AND status = 'dang-lam'", itemId);
        }
        return reason;
      }
      const message = (e as Error).message || String(e);
      // A publish that threw leaves the finished audio in .work: it is useless, the chunks are what is worth keeping.
      await rm(join(work, "audio.mp3"), { force: true }).catch(() => {});
      await rm(join(work, "audio.srt"), { force: true }).catch(() => {});
      if (lib.getDefaults().workKeepHours === 0) {
        db.run("UPDATE chapters SET work_complete = 0, work_used_at = NULL WHERE id = ?", chapterId);
        await rm(work, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
      }
      db.run("UPDATE job_items SET status = 'loi', error = ? WHERE id = ?", message, itemId);
      emit({ event: "chapter-failed", jobId, chapterId, error: message });
      return "failed";
    } finally {
      watcher.stop();
      o.signal?.removeEventListener("abort", onAbort);
    }
  }

  /**
   * The timer every running piece of work shares: lost lock, heartbeat, queue paused, job cancelled, and its
   * subject gone (the chapter for an item, the story for a video job: `itemId` null). `check` runs one tick now.
   */
  function watch(jobId: number, itemId: number | null, halt: (why: Stop) => void): { check: () => void; stop: () => void } {
    let lastBeat = lib.now();
    const check = () => {
      try {
        if (!owns()) return halt("lost");
        if (lib.now() - lastBeat >= (o.heartbeatMs ?? 10_000)) {
          lastBeat = lib.now();
          if (!heartbeat()) return halt("lost");
        }
        if (lib.settingsRow().queue_paused) return halt("pause");
        if (itemId === null) {
          const j = db.get("SELECT j.status, v.story_id FROM jobs j LEFT JOIN video_jobs v ON v.job_id = j.id WHERE j.id = ?", jobId);
          if (!j || j.status === "da-huy") return halt("cancel");
          if (j.story_id === null) return halt("deleted");
          return;
        }
        const it = db.get("SELECT ji.status, ji.chapter_id, j.status AS job_status FROM job_items ji JOIN jobs j ON j.id = ji.job_id WHERE ji.id = ?", itemId);
        if (!it || it.job_status === "da-huy") return halt("cancel");
        if (it.chapter_id === null || it.status === "bo-qua") return halt("deleted");
      } catch {
        // a busy database: try again at the next tick
      }
    };
    const timer = setInterval(check, o.pollMs ?? 1000);
    return { check, stop: () => clearInterval(timer) };
  }

  /** A video job (spec 4.4): same lock, timer and stop rules as a chapter; the work itself is in video.ts. */
  async function runVideo(jobId: number): Promise<"done" | "failed" | "lost" | "pause" | "interrupt" | "cancel" | "deleted"> {
    const ctl = new AbortController();
    let stop: Stop | null = null;
    const halt = (why: Stop) => {
      if (stop === null) {
        stop = why;
        ctl.abort();
      }
    };
    const onAbort = () => halt("interrupt");
    o.signal?.addEventListener("abort", onAbort, { once: true });
    if (o.signal?.aborted) halt("interrupt");
    const watcher = watch(jobId, null, halt);
    const ended = () => {
      const status = db.get("SELECT status FROM jobs WHERE id = ?", jobId)?.status as string | undefined;
      if (status === "xong" || status === "xong-co-loi") {
        lib.pruneHistory();
        emit({ event: "job-done", jobId, status });
      }
    };
    try {
      const r = await runVideoJob(lib, jobId, {
        tools: o.tools,
        signal: ctl.signal,
        // One tick right before publishing: a pause or cancel made a moment ago is not missed.
        owns: () => {
          watcher.check();
          return owns();
        },
        emit,
      });
      if (r !== "lost") ended();
      return r;
    } catch (e) {
      const why = stop as Stop | null;
      if (why === "lost") return "lost";
      if (why === null && !o.signal?.aborted) throw e;
      const reason = why ?? "interrupt";
      if (reason === "pause" || reason === "blocked") {
        db.run("UPDATE video_jobs SET progress_ms = 0 WHERE job_id = ?", jobId);
        db.run("UPDATE jobs SET status = 'tam-dung' WHERE id = ? AND status = 'dang-chay'", jobId);
        return "pause";
      }
      if (reason === "interrupt") {
        db.run("UPDATE video_jobs SET progress_ms = 0 WHERE job_id = ?", jobId);
        requeueHead(jobId);
        return "interrupt";
      }
      if (reason === "deleted") {
        endVideoJobStoryDeleted(lib, jobId);
        ended();
        return "deleted";
      }
      return "cancel";
    } finally {
      watcher.stop();
      o.signal?.removeEventListener("abort", onAbort);
    }
  }

  /** Moves the finished pair into out/ under the name the chapter has *now*, then records it in the DB. */
  async function publish(
    story: Row,
    chSnap: Row,
    itemId: number,
    jobId: number,
    mp3: string,
    srt: string,
    eff: { provider: string; voice: string; rate: number },
    durationS: number,
    workDir: string,
  ): Promise<"ok" | "lost"> {
    const chapterId = chSnap.id as number;
    const cur = db.get("SELECT * FROM chapters WHERE id = ?", chapterId);
    if (!cur) {
      db.run("UPDATE job_items SET status = 'bo-qua', note = 'chương đã bị xoá' WHERE id = ?", itemId);
      return "ok";
    }
    const name = chapterFileName(cur.position, cur.title);
    const out = lib.outDir(story.slug);
    const target = join(out, `${name}.mp3`);
    if (process.platform === "win32" && target.length >= 260) throw new Error(`Đường dẫn quá dài (${target.length} ký tự), hãy chọn thư viện ở thư mục ngắn hơn: ${target}`);
    if (!owns()) return "lost";
    await mkdir(out, { recursive: true });
    await rm(join(out, `${name}.srt`), { force: true });
    await rename(mp3, target);
    await rename(srt, join(out, `${name}.srt`));
    const old = cur.audio_file as string | null;
    const committed = db.tx(() => {
      if (!owns()) return false;
      db.run(
        `UPDATE chapters SET audio_file = ?, audio_text_hash = ?, audio_provider = ?, audio_voice = ?, audio_rate = ?,
           audio_duration = ?, audio_at = ?, wanted_file = ?, rename_pending = 0, work_used_at = ? WHERE id = ?`,
        name, contentHash(chSnap), eff.provider, eff.voice, eff.rate, durationS, lib.now(), name, lib.now(), chapterId,
      );
      db.run("UPDATE job_items SET status = 'xong', progress_done = progress_total WHERE id = ?", itemId);
      return true;
    });
    if (!committed) return "lost";
    const warnings: string[] = [];
    if (old !== null && old !== name) await lib.removeOutFiles(story.slug, old, warnings);
    // The voice stays for re-rendering unless the user turned that off (spec 2026-12-04-file-tam-giu-lai).
    if (lib.getDefaults().workKeepHours === 0) {
      db.run("UPDATE chapters SET work_complete = 0, work_used_at = NULL WHERE id = ?", chapterId);
      await rm(lib.workDir(chapterId), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
    } else {
      // Hash folders of earlier texts are dead weight once this render is published.
      await lib.pruneStaleHashDirs(chapterId, workDir);
    }
    emit({ event: "chapter-done", jobId, chapterId, file: `${name}.mp3`, durationS });
    // A move or retitle during the run is caught up now.
    await lib.syncNames(story.id as number);
    return "ok";
  }
}

