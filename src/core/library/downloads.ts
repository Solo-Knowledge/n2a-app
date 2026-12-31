// Saving a story from a source (spec phase 6a, 4.5) and the background download of its table of contents and text (4.4).
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isWebp, webpToPng } from "../media/ffmpeg";
import { SourceNotFound } from "../sources/errors";
import type { PoliteClient } from "../sources/http";
import type { Source, SourceCtx, SourceWait, StoryInfo } from "../sources/types";
import { type DownloadEvent, type DrainMemo, drainPending, type FetchOptions, storyExists } from "./chapter-fetch";
import type { Library, WorkKind } from "./library";
import { checkStory, checkTail, syncStory, type TocCache } from "./source-check";
import { sourceStopOf } from "./source-stop";
import { WakeSignal } from "./wake";

/** Downloads the cover into `.cover-tmp/` as a file `addStory` can read (a WebP becomes PNG). Throws when it cannot be had. */
async function fetchCover(lib: Library, url: string, ctx: SourceCtx, written: string[], have?: Uint8Array): Promise<string> {
  const bytes = have ?? (await ctx.http.getBytes(url, { signal: ctx.signal, priority: ctx.priority })).bytes;
  const dir = lib.coverTmpDir();
  await mkdir(dir, { recursive: true });
  const base = join(dir, randomUUID());
  const raw = `${base}.bin`;
  written.push(raw);
  await writeFile(raw, bytes);
  if (!isWebp(bytes)) return raw;
  if (!lib.opts.tools) throw new Error("Chưa cấu hình ffmpeg.");
  const png = `${base}.png`;
  written.push(png);
  await webpToPng(await lib.opts.tools(), raw, png, ctx.signal);
  return png;
}

export async function saveFromSource(
  lib: Library,
  source: Source,
  url: string,
  ctx: SourceCtx,
  seen?: { info: StoryInfo; cover?: Uint8Array },
): Promise<{ slug: string; created: boolean; warnings: string[] }> {
  const existing = lib.findSourced(source.id, url);
  if (existing) return { slug: existing.slug, created: false, warnings: [] };
  // Without the page the user just viewed, read it in the background lane (more retries than an interactive request).
  const info = seen?.info ?? (await source.story(url, { ...ctx, priority: "background" }));
  const warnings: string[] = [];
  const written: string[] = [];
  let thumbnail: string | undefined;
  if (info.cover) {
    try {
      thumbnail = await fetchCover(lib, info.cover, ctx, written, seen?.cover);
    } catch (e) {
      if (ctx.signal?.aborted) throw e;
      warnings.push(`Không tải được ảnh bìa, dùng ảnh tự vẽ: ${(e as Error).message}`);
    }
  }
  try {
    let added;
    try {
      added = await lib.addStory({ name: info.name, description: info.description, thumbnail, sourceUrl: url, source: source.id });
    } catch (e) {
      if (thumbnail === undefined || (e as Error).name !== "InputError") throw e;
      // The image was not readable: fall back to the drawn thumbnail.
      warnings.push(`Ảnh bìa không đọc được, dùng ảnh tự vẽ: ${(e as Error).message}`);
      added = await lib.addStory({ name: info.name, description: info.description, sourceUrl: url, source: source.id });
    }
    return { slug: added.slug, created: true, warnings: [...warnings, ...added.warnings] };
  } finally {
    for (const f of written) await rm(f, { force: true }).catch(() => {});
  }
}

export type RunOptions = Omit<FetchOptions, "onEvent"> & {
  /** `work` names the piece of work the event comes from: several pieces of one story may be under way at once. */
  onEvent: (e: DownloadEvent, work?: WorkKind) => void;
  /** A piece of work ended, for whatever reason (done, error, dropped). */
  onWorkEnd?: (slug: string, work: WorkKind) => void;
  sources: Source[];
  /** Each piece of work gets `http.forSource(its source)`, so every call counts under that source's limit. */
  http: Pick<PoliteClient, "forSource">;
  enabled: (sourceId: string) => boolean;
  /** Toc pages of the manual checks stopped part way; kept by the caller across runs. */
  tocCache: TocCache;
  /**
   * Fired by the caller when new work was asked for. The run then also takes up again the pieces it had left for a later
   * run, after the step in hand, or at once when every runnable piece waits out its source's limit.
   */
  wake?: WakeSignal;
};
type Work = ReturnType<Library["sourceWork"]>[number];
type Step = AsyncGenerator<void, void>;
type Active = { w: Work; gen: Step; yielded: boolean; park?: () => void };
type Outcome = { key: string; a: Active } & ({ done: boolean } | { error: unknown });

/** Lower goes first: the chapters the user chose, a manual check, downloads, daily checks, then content syncs. */
const RANK: Record<WorkKind, number> = { selected: 0, check: 1, download: 2, tail: 3, sync: 4 };

/** Whether a started piece of work may go on: its story is there, not in error, its source not stopped, a paused story keeps only what the user asked for, and a daily check gives way to a full one. */
function mayGoOn(lib: Library, w: Work): boolean {
  const r = lib.db.get("SELECT paused, fetch_error, check_wanted, EXISTS (SELECT 1 FROM source_stops WHERE source = stories.source) AS stopped FROM stories WHERE id = ?", w.storyId);
  if (!r || r.fetch_error !== null || r.stopped) return false;
  // A full check was asked (by the user, or by the tail itself falling back): it runs as its own piece, with the toc cache.
  if (w.kind === "tail" && r.check_wanted === 1) return false;
  return !(r.paused && (w.kind === "download" || w.kind === "tail"));
}

function startWork(lib: Library, source: Source, w: Work, ctx: SourceCtx, run: RunOptions, signal: AbortSignal): Step {
  const o = { signal, tocCache: run.tocCache, onEvent: (e: DownloadEvent) => run.onEvent(e, w.kind) };
  if (w.kind === "download" || w.kind === "selected") return downloadStory(lib, source, w, ctx, o);
  if (w.kind === "check") return checkStory(lib, source, w, ctx, o);
  if (w.kind === "tail") return checkTail(lib, source, w, ctx, o);
  return syncStory(lib, source, w, ctx, o);
}

/**
 * The download lane of the library: every piece of work (download, check, sync of a story) is a generator that
 * yields after each toc page and each chapter; after each step the most urgent piece is picked again, so a chapter the
 * user chose runs between two chapters of a long download, which then goes on where it was. One step at a time, except
 * that a step whose request waits out its source's limit (`onWait`: the wait is over a second) is parked: it keeps
 * waiting (a raised limit or the user's resume wakes it, an abort ends it) while the work of the other sources goes on;
 * no other piece of that source starts meanwhile. Ends with `idle` when nothing is left. An error that stops a source
 * writes its stop and ends every piece of work of that source; the others go on. Never creates a job. An abort, or a
 * failure of the run itself (the database), ends the steps in flight and returns once they have ended; they write nothing.
 */
export async function runDownloads(lib: Library, o: RunOptions): Promise<void> {
  const active = new Map<string, Active>();
  const idle = new Set<string>(); // pieces of work that did nothing or failed this run: left for the next run
  const inflight = new Map<string, Promise<void>>(); // source -> the step it runs now
  const settled: Outcome[] = [];
  let poke: (() => void) | null = null;
  // The steps run under a signal of their own: also cut when the run ends by an exception, or a parked step would live on
  // beside the next run and do the same work twice.
  const steps = new AbortController();
  const cut = () => steps.abort();
  if (o.signal.aborted) cut();
  else o.signal.addEventListener("abort", cut, { once: true });
  const aborted = new Promise<void>((r) => steps.signal.addEventListener("abort", () => r(), { once: true }));
  const wake = o.wake ?? new WakeSignal();
  let seen = wake.count;
  const keyOf = (w: Work) => `${w.storyId}:${w.kind}`;
  const sourceOf = (w: Work) => (o.enabled(w.source) ? o.sources.find((s) => s.id === w.source) : undefined);
  const drop = async (which: (w: Work) => boolean) => {
    for (const [k, a] of [...active]) {
      if (inflight.has(a.w.source) || !which(a.w)) continue;
      active.delete(k);
      await a.gen.return(undefined).catch(() => {});
      o.onWorkEnd?.(a.w.slug, a.w.kind);
    }
  };
  const begin = (key: string, a: Active): Promise<void> => {
    const source = a.w.source;
    const step = a.gen.next().then(
      (r) => void settled.push({ key, a, done: r.done === true }),
      (error: unknown) => void settled.push({ key, a, error }),
    ).finally(() => {
      inflight.delete(source);
      a.park = undefined;
      const p = poke;
      poke = null;
      p?.();
    });
    inflight.set(source, step);
    return step;
  };
  /** One step's result; false: the run was aborted. */
  const finish = async (out: Outcome): Promise<boolean> => {
    const { key, a } = out;
    if (!("error" in out)) {
      if (!out.done) a.yielded = true;
      else {
        active.delete(key);
        o.onWorkEnd?.(a.w.slug, a.w.kind);
        if (!a.yielded) idle.add(key); // it found nothing to do: do not start it again this run
      }
      return true;
    }
    const e = out.error;
    active.delete(key);
    if (o.signal.aborted) return false;
    const w = a.w;
    o.onWorkEnd?.(w.slug, w.kind);
    const exists = storyExists(lib, w.storyId);
    const storyError = (message: string) => {
      if (!exists) return;
      lib.setStoryFetchError(w.storyId, message);
      o.onEvent({ type: "story-error", slug: w.slug, message });
    };
    const stop = sourceStopOf(e);
    if (e instanceof SourceNotFound) {
      // Only a toc page lets a 404 out (a chapter becomes loi-tai): the story is gone from the source, the rest goes on.
      storyError(e.message);
      await drop((x) => x.storyId === w.storyId);
    } else if (stop) {
      lib.setSourceStop(w.source, { kind: stop.kind, message: stop.message, retryAt: stop.retryAt });
      o.onEvent({ type: "source-stop", source: w.source, slug: w.slug, kind: stop.kind, message: stop.message, retryAt: stop.retryAt, status: stop.status });
      if (stop.kind === "layout") storyError(stop.message);
      await drop((x) => x.source === w.source);
    } else {
      // Not an error of the source (a bug, a local write error): kept on the story, or every later run would meet it
      // again. The user goes on with "Tiếp tục"; the other stories go on now.
      storyError(`Lỗi không mong đợi: ${(e as Error).message}`);
      idle.add(key);
    }
    return true;
  };
  try {
    for (;;) {
      if (o.signal.aborted) return;
      for (let out = settled.shift(); out; out = settled.shift()) if (!(await finish(out))) return;
      await drop((w) => !sourceOf(w) || !mayGoOn(lib, w));
      if (wake.count !== seen) {
        seen = wake.count;
        idle.clear(); // new work was asked for: what found nothing or failed before may go now
      }
      const work = lib.sourceWork();
      const order = new Map(work.map((w, i) => [keyOf(w), i]));
      let best: { key: string; w: Work; rank: number; at: number } | null = null;
      const consider = (key: string, w: Work, at: number) => {
        if (inflight.has(w.source)) return; // its source is busy: one step of a source at a time
        const rank = RANK[w.kind];
        if (!best || rank < best.rank || (rank === best.rank && at < best.at)) best = { key, w, rank, at };
      };
      // A piece already started goes on before a new one of the same rank.
      for (const [key, a] of active) consider(key, a.w, -1);
      for (const w of work) {
        const key = keyOf(w);
        if (!active.has(key) && !idle.has(key) && sourceOf(w)) consider(key, w, order.get(key)!);
      }
      const pick = best as { key: string; w: Work } | null;
      if (!pick) {
        if (inflight.size === 0) {
          o.onEvent({ type: "idle" });
          return;
        }
        // Every runnable piece is parked: wait for one of them, a wake, or an abort.
        if (settled.length > 0) continue;
        await Promise.race([new Promise<void>((r) => (poke = r)), aborted, wake.after(seen)]);
        poke = null;
        continue;
      }
      let a = active.get(pick.key);
      if (!a) {
        const w = pick.w;
        const fresh: Active = { w, gen: undefined as unknown as Step, yielded: false };
        const onWait = (wait: SourceWait) => {
          o.onEvent({ type: "wait", slug: w.slug, wait }, w.kind);
          fresh.park?.();
        };
        const ctx: SourceCtx = { http: o.http.forSource(w.source), signal: steps.signal, priority: "background", onWait };
        fresh.gen = startWork(lib, sourceOf(w)!, w, ctx, o, steps.signal);
        a = fresh;
        active.set(pick.key, a);
      }
      const parked = new Promise<void>((r) => (a.park = r));
      await Promise.race([begin(pick.key, a), parked]);
    }
  } finally {
    // Ends the steps in flight at once and waits for them, so nothing writes after the run has returned.
    o.signal.removeEventListener("abort", cut);
    cut();
    await Promise.allSettled([...inflight.values()]);
    for (const [k, a] of [...active]) {
      active.delete(k);
      await a.gen.return(undefined).catch(() => {});
      o.onWorkEnd?.(a.w.slug, a.w.kind);
    }
  }
}

/**
 * One story: the table of contents page by page, and right after each page the text of its chapters still `chua-tai`
 * (one request at a time, so a toc page and its chapters alternate). After `LOCKED_STREAK` locked chapters in a row no
 * chapter page is opened any more: the chapters after them, and those later toc pages add, are inferred `bi-khoa`.
 * The toc remembers its next page (`toc_next`): resuming first downloads the pending chapters, opens the toc again
 * (page 1, for the page count) and reads on from there. A `selected` piece only downloads the chapters the user chose.
 */
async function* downloadStory(lib: Library, source: Source, w: Work, ctx: SourceCtx, o: FetchOptions): Step {
  const { slug, storyId } = w;
  const memo: DrainMemo = { streak: null }; // the streak goes on across toc pages
  const gone = () => o.signal.aborted || !storyExists(lib, storyId);
  if (w.kind === "selected") {
    if (!lib.nextPendingChapter(storyId, true)) return;
    o.onEvent({ type: "story-start", slug, phase: "text" });
    if ((yield* drainPending(lib, source, w, ctx, o, memo, true)) === "stopped") return;
    o.onEvent({ type: "story-done", slug });
    return;
  }
  const s = lib.storyById(storyId);
  if (!s.toc_done) {
    o.onEvent({ type: "story-start", slug, phase: "toc" });
    const next = (s.toc_next ?? 1) as number;
    const last = (s.toc_pages ?? null) as number | null;
    if (next > 1 && (yield* drainPending(lib, source, w, ctx, o, memo)) === "stopped") return;
    const reader = await source.openToc(w.sourceUrl, ctx);
    if (gone()) return;
    // The old last page was read whole: read it again, the toc may have grown inside it. Past the end: from page 1.
    let k = last !== null && next === last + 1 ? last : next;
    if (k > reader.pages) k = 1;
    let first = k > 1 && k === next;
    for (; k <= reader.pages; k++) {
      const { entries, pages } = await reader.read(k, ctx);
      if (gone()) return;
      const added = lib.appendTocEntries(storyId, entries);
      lib.setTocProgress(storyId, k + 1, pages);
      o.onEvent({ type: "toc-page", slug, page: k, pages });
      if (first && added === 0 && k < pages) {
        // A middle page with nothing new: the remembered page is not where the toc stands now. Read it all again.
        first = false;
        k = 0;
        yield;
        continue;
      }
      first = false;
      yield;
      if ((yield* drainPending(lib, source, w, ctx, o, memo)) === "stopped") return;
    }
    if (gone()) return;
    lib.markTocDone(storyId);
  }
  if (lib.nextPendingChapter(storyId)) {
    o.onEvent({ type: "story-start", slug, phase: "text" });
    if ((yield* drainPending(lib, source, w, ctx, o, memo)) === "stopped") return;
  }
  o.onEvent({ type: "story-done", slug });
}
