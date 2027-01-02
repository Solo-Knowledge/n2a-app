// Call-rate gate of the TTS providers: one queue per provider, calls remembered for the last 60 minutes.
// Pure of Electron and of the library; the only I/O is the optional JSON file.
import { readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { nextCallAt } from "../sources/limits";
import { configDir } from "../user-config";
import type { TtsLimit } from "./limits";

type Env = Record<string, string | undefined>;

const HOUR = 3_600_000;
const SLICE_MS = 1000; // a long wait sleeps in slices, so a changed limit or an abort is seen within a second

export const ttsHistoryFile = (env?: Env): string => join(configDir(env), "tts-history.json");

const realSleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const onAbort = () => {
      clearTimeout(t);
      reject(abortError());
    };
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });

const abortError = () => new DOMException("Đã huỷ", "AbortError");

export class TtsGate {
  private readonly calls = new Map<string, number[]>();
  private readonly tails = new Map<string, Promise<void>>();
  private readonly limitOf: (providerId: string) => TtsLimit;
  private readonly file: string | null;
  private readonly now: () => number;
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  private readonly saveDelayMs: number;
  private timer: NodeJS.Timeout | null = null;
  private dirty = false;
  private chain: Promise<void> = Promise.resolve();

  constructor(o: {
    limitOf: (providerId: string) => TtsLimit;
    file?: string | null;
    now?: () => number;
    sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
    saveDelayMs?: number;
  }) {
    this.limitOf = o.limitOf;
    this.file = o.file ?? null;
    this.now = o.now ?? Date.now;
    this.sleep = o.sleep ?? realSleep;
    this.saveDelayMs = o.saveDelayMs ?? 1000;
    if (this.file) this.load(this.file);
  }

  private load(file: string): void {
    try {
      const raw = JSON.parse(readFileSync(file, "utf8")) as { calls?: unknown };
      const cut = this.now() - HOUR;
      if (!raw || typeof raw.calls !== "object" || raw.calls === null) return;
      for (const [id, list] of Object.entries(raw.calls)) {
        if (!Array.isArray(list)) continue;
        const ok = list.filter((t): t is number => typeof t === "number" && Number.isFinite(t) && t >= cut);
        if (ok.length > 0) this.calls.set(id, ok.sort((a, b) => a - b));
      }
    } catch {
      this.calls.clear();
    }
  }

  /** Resolves when one call may start now; the call is already recorded. Rejects when `signal` aborts. */
  async wait(providerId: string, signal?: AbortSignal, onWait?: (until: number | null) => void): Promise<void> {
    if (signal?.aborted) throw abortError();
    const prev = this.tails.get(providerId) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((r) => (release = r));
    this.tails.set(providerId, mine);
    let head = false;
    try {
      await raceAbort(prev, signal);
      head = true;
      await this.turn(providerId, signal, onWait);
    } finally {
      // An aborted waiter still in line hands the turn on only after the one before it is done.
      if (head) release();
      else void prev.then(release);
    }
  }

  private async turn(id: string, signal: AbortSignal | undefined, onWait?: (until: number | null) => void): Promise<void> {
    let told: number | null = null;
    try {
      for (;;) {
        if (signal?.aborted) throw abortError();
        const now = this.now();
        const list = this.calls.get(id) ?? [];
        const at = nextCallAt(this.limitOf(id), list, now, false);
        if (at <= now) {
          this.record(id, now);
          return;
        }
        if (at - now > SLICE_MS && onWait && told !== at) {
          told = at;
          onWait(at);
        }
        await this.sleep(Math.min(at - now, SLICE_MS), signal);
      }
    } finally {
      if (told !== null) onWait?.(null);
    }
  }

  private record(id: string, now: number): void {
    const list = (this.calls.get(id) ?? []).filter((t) => t >= now - HOUR);
    list.push(now);
    list.sort((a, b) => a - b);
    this.calls.set(id, list);
    this.later();
  }

  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.dirty) this.saveNow();
    await this.chain;
  }

  private later(): void {
    if (!this.file) return;
    this.dirty = true;
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.saveNow();
    }, this.saveDelayMs);
    this.timer.unref();
  }

  /** One write at a time (temp file, then rename); a failure never reaches the caller. */
  private saveNow(): void {
    const file = this.file;
    if (!file) return;
    this.dirty = false;
    const cut = this.now() - HOUR;
    const calls: Record<string, number[]> = {};
    for (const [id, list] of this.calls) {
      const keep = list.filter((t) => t >= cut);
      if (keep.length > 0) calls[id] = keep;
    }
    const text = JSON.stringify({ v: 1, calls });
    this.chain = this.chain.then(async () => {
      try {
        await mkdir(dirname(file), { recursive: true });
        const tmp = `${file}.tmp`;
        await writeFile(tmp, text, "utf8");
        await rename(tmp, file);
      } catch {
        // history is a convenience; never fail a call for it
      }
    });
  }
}

function raceAbort(p: Promise<void>, signal?: AbortSignal): Promise<void> {
  if (!signal) return p;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener("abort", onAbort, { once: true });
    p.then(
      () => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      },
      () => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      },
    );
  });
}
