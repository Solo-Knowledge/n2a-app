// The local operation log: what the app did, which commands the user ran and what failed. Free of Electron so it can be tested.
// It stays on this machine (`<config folder>/logs/n2a.log`), is bounded in size, and never holds a key, the text of a
// story or the arguments of a command. One line per entry: `<ISO time> <LEVEL> <event> <JSON fields>`.
// `start` / `quit` bracket a run: a log whose last line is not `app-quit` means the previous run did not end normally.
import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { redactSecrets } from "../core/providers/http";
import type { AppEvent } from "../shared/ipc";
import type { GateEvent } from "../core/sources/gate";
import { ProxyStore } from "../core/proxy/store";

export type LogLevel = "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_FILES = 5;
/** Longest text of one field (a stack or a tool's output may be huge). */
const MAX_TEXT = 4000;

export class OpLog {
  private size: number | null = null;
  private closed = false;
  private readonly now: () => Date;
  private readonly secrets: () => string[];
  private readonly maxBytes: number;
  private readonly maxFiles: number;

  /** `secrets` = the keys to hide, read again for every entry (the user may have just saved a new one). */
  constructor(
    readonly dir: string,
    o: { now?: () => Date; secrets?: () => string[]; maxBytes?: number; maxFiles?: number } = {},
  ) {
    this.now = o.now ?? (() => new Date());
    this.secrets = o.secrets ?? (() => []);
    this.maxBytes = o.maxBytes ?? MAX_BYTES;
    this.maxFiles = o.maxFiles ?? MAX_FILES;
  }

  /** Synchronous, so the last line before a crash is on disk. Never throws: a full disk must not break the app. */
  write(level: LogLevel, event: string, fields: LogFields = {}): void {
    if (this.closed) return;
    try {
      const line = `${this.now().toISOString()} ${level.toUpperCase()} ${event} ${this.format(fields)}\n`;
      const bytes = Buffer.byteLength(line);
      this.ensureDir();
      this.size ??= this.sizeOnDisk();
      if (this.size > 0 && this.size + bytes > this.maxBytes) this.rotate();
      appendFileSync(this.file(0), line, { encoding: "utf8", mode: 0o600 });
      this.size += bytes;
    } catch {
      this.size = null; // unknown now: measure again next time
    }
  }

  /** Marks the start of a run: reports an earlier run that did not quit normally, then writes `app-start`. */
  start(fields: LogFields): void {
    try {
      const prev = readFileSync(this.file(0), "utf8");
      const last = prev.split("\n").findLast((l) => l.trim() !== "");
      if (last !== undefined) {
        if (!prev.endsWith("\n")) {
          appendFileSync(this.file(0), "\n", { encoding: "utf8", mode: 0o600 });
          this.size = null;
        }
        if (!/^\S+ \S+ app-quit(\s|$)/.test(last)) {
          const m = /^(\d{4}-\d\d-\d\dT[\d:.]+Z) [A-Z]+ (\S+) /.exec(last);
          this.write("warn", "previous-run-unclean", m ? { lastTime: m[1], lastEvent: m[2] } : {});
        }
      }
    } catch {
      // no file yet (first run) or unreadable: nothing to report
    }
    this.write("info", "app-start", fields);
  }

  /** Marks a normal end; later writes are dropped so the last line stays `app-quit`. */
  quit(): void {
    this.write("info", "app-quit");
    this.closed = true;
  }

  ensureDir(): string {
    mkdirSync(this.dir, { recursive: true });
    return this.dir;
  }

  private file(n: number): string {
    return join(this.dir, n === 0 ? "n2a.log" : `n2a.${n}.log`);
  }

  private sizeOnDisk(): number {
    return statSync(this.file(0), { throwIfNoEntry: false })?.size ?? 0;
  }

  /**
   * n2a.log → n2a.1.log → … ; the oldest one is dropped. Files only move up to the first free number, so trying again
   * after a failure moves nothing twice. On Windows another program may hold `n2a.log`: then it keeps growing until it is free.
   */
  private rotate(): void {
    try {
      const exists = (n: number) => statSync(this.file(n), { throwIfNoEntry: false }) !== undefined;
      let free = 1;
      while (free < this.maxFiles - 1 && exists(free)) free++;
      rmSync(this.file(free), { force: true });
      for (let n = free - 1; n >= 0; n--) renameSync(this.file(n), this.file(n + 1));
      this.size = 0;
    } catch {
      // still held: the entry is appended to the current file
    }
  }

  private format(fields: LogFields): string {
    const secrets = this.secrets();
    const home = homedir();
    return JSON.stringify(fields, (_k, v: unknown) => {
      if (typeof v !== "string") return v;
      // Redact first, cut after: a key split by the cut would otherwise survive as its first half.
      let s = hideShort(redactSecrets(v, secrets), secrets);
      if (home.length > 1) s = s.split(home).join("~");
      return s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}…` : s;
    });
  }
}

/**
 * `redactSecrets` leaves secrets under 4 characters alone, as they are found inside ordinary words. The log may lose a
 * word but never keep a password: here they are hidden wherever they stand as a word of their own.
 */
function hideShort(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const s of secrets) {
    if (s === "" || s.length >= 4) continue;
    const word = s.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${word}(?![\\p{L}\\p{N}])`, "gu"), "***");
  }
  return out;
}

/** The passwords of `proxies.txt` in `dir` (for `secrets`); none when it cannot be read. */
export function proxySecrets(dir: string): string[] {
  try {
    // A `{session}` password goes out with a code in its place: its fixed parts are hidden instead.
    return new ProxyStore(dir).read().lines.flatMap((l) => l.pass.split("{session}").filter((x) => x !== ""));
  } catch {
    return [];
  }
}

/** An error as log fields. */
export function errorFields(e: unknown): LogFields {
  if (!(e instanceof Error)) return { message: String(e) };
  const cause = e.cause === undefined ? undefined : e.cause instanceof Error ? e.cause.message : String(e.cause);
  return { error: e.name, message: e.message, stack: e.stack, ...(cause === undefined ? {} : { cause }) };
}

/** The log entry of a source gate event: an IP that failed, a source that left one IP for another. */
export function gateLogEntry(e: GateEvent): [LogLevel, string, LogFields] | null {
  if (e.type === "ip-fault") {
    const f = e.fault;
    return ["warn", "source.ip-fault", { source: f.source, host: f.host, ip: f.ip, kind: f.kind, until: f.until }];
  }
  if (e.type === "switched") return ["info", "source.switched", { source: e.source, from: e.from, to: e.to, kind: e.kind }];
  return null;
}

/**
 * The log entry of an app event; null = not logged (progress ticks, refresh signals, and what the controller logs itself
 * with more detail). Fields are picked by name, so a title or a file name never gets in (video-started logs `story`, the story's display name).
 */
export function eventLogEntry(e: AppEvent): [LogLevel, string, LogFields] | null {
  if (e.type === "queue") {
    const q = e.event;
    const name = `queue.${q.event}`;
    switch (q.event) {
      case "progress":
      case "video-progress":
      case "limit-wait":
        return null;
      case "job-started":
        return ["info", name, { jobId: q.jobId, chapters: q.chapters }];
      case "chapter-started":
        return ["info", name, { jobId: q.jobId, chapterId: q.chapterId }];
      case "chapter-done":
        return ["info", name, { jobId: q.jobId, chapterId: q.chapterId, durationS: q.durationS }];
      case "chapter-failed":
        return ["error", name, { jobId: q.jobId, chapterId: q.chapterId, error: q.error }];
      case "job-done":
        return [q.status === "xong" ? "info" : "warn", name, { jobId: q.jobId, status: q.status }];
      case "queue-paused":
        return ["warn", name, { reason: q.reason }];
      case "video-started":
        return ["info", name, { jobId: q.jobId, story: q.story }];
      case "video-done":
        return ["info", name, { jobId: q.jobId }];
      case "video-failed":
        return ["error", name, { jobId: q.jobId, error: q.error }];
      case "stopped":
        return ["info", name, { done: q.done, failed: q.failed, jobs: q.jobs, paused: q.paused, pauseReason: q.pauseReason, interrupted: q.interrupted, lostLock: q.lostLock }];
    }
  }
  if (e.type === "downloads") {
    const d = e.event;
    const name = `downloads.${d.type}`;
    switch (d.type) {
      case "story-start":
        return ["info", name, { slug: d.slug, phase: d.phase }];
      case "story-done":
      case "check-start":
        return ["info", name, { slug: d.slug }];
      case "check-done":
      case "sync-done":
        return ["info", name, { slug: d.slug, ...d.summary }];
      case "story-error":
      case "check-error":
        return ["error", name, { slug: d.slug, message: d.message }];
      case "source-stop":
        return ["warn", name, { slug: d.slug, source: d.source, kind: d.kind, status: d.status, retryAt: d.retryAt, message: d.message }];
      case "wait":
        return ["info", name, { slug: d.slug, why: d.wait.why, until: d.wait.why === "limit" ? d.wait.until : null }];
      case "chapter-done":
        return d.result === "ok" ? null : ["warn", name, { slug: d.slug, chapterId: d.chapterId, result: d.result }];
      default:
        return null;
    }
  }
  if (e.type === "assets") {
    const a = e.event;
    if (a.event === "asset-done") return ["info", "assets.asset-done", { id: a.id }];
    if (a.event === "asset-failed") return ["error", "assets.asset-failed", { id: a.id, error: a.error }];
  }
  return null;
}
