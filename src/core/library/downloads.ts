// Saving a story from a source (spec phase 6a, 4.5) and the background download of its table of contents and text (4.4).
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isWebp, webpToPng } from "../media/ffmpeg";
import { SourceLayoutChanged, SourceNotFound, SourceRefused, SourceTransient } from "../sources/errors";
import type { PoliteClient } from "../sources/http";
import type { RenderPage, Source, SourceCtx } from "../sources/types";
import { type Library, normalizeStoredText } from "./library";
import { checkStory, type CheckSummary, syncStory, type SyncSummary } from "./source-check";

/** Downloads the cover into `.cover-tmp/` as a file `addStory` can read (a WebP becomes PNG). Throws when it cannot be had. */
async function fetchCover(lib: Library, url: string, ctx: SourceCtx, written: string[]): Promise<string> {
  const { bytes } = await ctx.http.getBytes(url, { signal: ctx.signal, priority: ctx.priority });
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
): Promise<{ slug: string; created: boolean; warnings: string[] }> {
  const existing = lib.findSourced(source.id, url);
  if (existing) return { slug: existing.slug, created: false, warnings: [] };
  const info = await source.story(url, ctx);
  const warnings: string[] = [];
  const written: string[] = [];
  let thumbnail: string | undefined;
  if (info.cover) {
    try {
      thumbnail = await fetchCover(lib, info.cover, ctx, written);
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

export type DownloadEvent =
  | { type: "story-start"; slug: string; phase: "toc" | "text" }
  | { type: "toc-page"; slug: string; page: number; pages: number }
  | { type: "chapter-start"; slug: string; chapterId: number }
  | { type: "chapter-done"; slug: string; chapterId: number; result: "ok" | "bi-khoa" | "loi-tai" }
  | { type: "story-error"; slug: string; message: string }
  | { type: "story-done"; slug: string }
  | { type: "check-start"; slug: string }
  | { type: "check-page"; slug: string; page: number; pages: number }
  | { type: "check-done"; slug: string; summary: CheckSummary }
  | { type: "check-error"; slug: string; message: string }
  | { type: "sync-chapter"; slug: string; done: number; total: number }
  | { type: "sync-done"; slug: string; summary: SyncSummary }
  | { type: "idle" };

/** Consecutive locked chapters after which the rest of the story is taken as locked without opening it. */
export const LOCKED_STREAK = 5;
/** Consecutive chapters that fail because the source cannot be reached, after which the story stops for this run. */
export const TRANSIENT_STREAK = 5;
/** Fewest non-whitespace characters a downloaded chapter must have. */
export const MIN_CHAPTER_CHARS = 300;

/** null = the text is accepted; otherwise the reason it becomes `loi-tai`. */
export function acceptChapterText(text: string): string | null {
  const n = text.normalize("NFC").replace(/\s/g, "").length;
  if (n === 0) return "Trang không có nội dung chương.";
  if (n < MIN_CHAPTER_CHARS) return `Nội dung quá ngắn (${n} ký tự, cần ít nhất ${MIN_CHAPTER_CHARS}).`;
  return null;
}

export type RunOptions = {
  sources: Source[];
  http: PoliteClient;
  enabled: (sourceId: string) => boolean;
  signal: AbortSignal;
  onEvent: (e: DownloadEvent) => void;
  /** Finishes a page offline for the sources that need it. */
  render?: RenderPage;
};
type Work = ReturnType<Library["sourceWork"]>[number];

export const storyExists = (lib: Library, id: number) => !!lib.db.get("SELECT 1 FROM stories WHERE id = ?", id);
export const isStop = (e: unknown) => e instanceof SourceRefused || e instanceof SourceLayoutChanged;

/** Locked chapters right before `position`, so a resumed run keeps counting the streak. */
function lockedBefore(lib: Library, storyId: number, position: number): number {
  let n = 0;
  for (const r of lib.db.all("SELECT fetch_state AS f FROM chapters WHERE story_id = ? AND position < ? ORDER BY position DESC LIMIT ?", storyId, position, LOCKED_STREAK)) {
    if (r.f !== "bi-khoa") break;
    n++;
  }
  return n;
}

/**
 * Downloads, oldest story first, the contents and the text of the stories saved from a source, until nothing is left
 * to do; then emits `idle`. Never creates a job. A story deleted meanwhile is skipped; an abort leaves the chapter in
 * hand `chua-tai` and writes nothing.
 */
export async function runDownloads(lib: Library, o: RunOptions): Promise<void> {
  const ctx: SourceCtx = { http: o.http, signal: o.signal, priority: "background", render: o.render };
  const stopped = new Set<string>(); // sources that refused this run
  const skipped = new Set<string>(); // `${storyId}:${kind}` taken this run
  for (;;) {
    if (o.signal.aborted) return;
    const w = lib
      .sourceWork() // chosen again after every story turn: a story downloaded now may be checked now
      .find((x) => !stopped.has(x.source) && !skipped.has(`${x.storyId}:${x.kind}`) && o.enabled(x.source) && o.sources.some((s) => s.id === x.source));
    if (!w) break;
    const source = o.sources.find((s) => s.id === w.source)!;
    skipped.add(`${w.storyId}:${w.kind}`); // a kind of work is taken once per story per run; what is left is for the next run
    try {
      if (w.kind === "download") await downloadStory(lib, source, w, ctx, o, stopped);
      else {
        if (w.kind === "check") await checkStory(lib, source, w, ctx, o);
        else await syncStory(lib, source, w, ctx, o);
        // A refusal or an untrusted toc is recorded as the story's error: do not hammer this source with the next story.
        if (!o.signal.aborted && storyExists(lib, w.storyId) && lib.storyById(w.storyId).fetch_error) stopped.add(source.id);
      }
    } catch (e) {
      if (o.signal.aborted) return;
      if (!storyExists(lib, w.storyId)) continue;
      o.onEvent({ type: "story-error", slug: w.slug, message: (e as Error).message });
    }
  }
  if (!o.signal.aborted) o.onEvent({ type: "idle" });
}

/**
 * Downloads the chapters still `chua-tai`, one request at a time, keeping the locked streak. "stopped" when the story
 * must stop (abort, deleted, an outage already recorded). A chapter with `force_open` is always opened: it does not
 * count in the streak, and it is not marked locked without a request. Throws `SourceRefused`/`SourceLayoutChanged`.
 */
export type DrainMemo = { streak: number | null; transient: number };

export async function drainPending(lib: Library, source: Source, story: { storyId: number; slug: string }, ctx: SourceCtx, o: Pick<RunOptions, "signal" | "onEvent">, memo: DrainMemo = { streak: null, transient: 0 }): Promise<"done" | "stopped"> {
  const { storyId, slug } = story;
  const m = memo;
  for (;;) {
    if (o.signal.aborted || !storyExists(lib, storyId)) return "stopped";
    const ch = lib.nextPendingChapter(storyId);
    if (!ch) return "done";
    if (!ch.forceOpen) {
      m.streak ??= lockedBefore(lib, storyId, ch.position);
      if (m.streak >= LOCKED_STREAK) {
        lib.markRestLocked(storyId, ch.position - 1);
        continue; // only chapters with force_open are left
      }
    }
    o.onEvent({ type: "chapter-start", slug, chapterId: ch.id });
    let result: "ok" | "bi-khoa" | "loi-tai";
    try {
      const r = await source.chapter(ch.sourceUrl, ctx);
      if (o.signal.aborted) return "stopped";
      if (r.kind === "locked") {
        lib.setFetchState(ch.id, "bi-khoa");
        result = "bi-khoa";
      } else {
        const text = normalizeStoredText(r.text);
        const why = acceptChapterText(text);
        if (why) {
          lib.setFetchState(ch.id, "loi-tai", why);
          result = "loi-tai";
        } else if (await lib.storeFetchedText(ch.id, text)) {
          result = "ok";
        } else {
          return "stopped"; // the story was deleted meanwhile
        }
      }
    } catch (e) {
      if (o.signal.aborted) return "stopped";
      if (isStop(e)) throw e;
      lib.setFetchState(ch.id, "loi-tai", (e as Error).message);
      result = "loi-tai";
      if (ch.forceOpen) lib.clearForceOpen(ch.id);
      else if (e instanceof SourceTransient) m.transient++;
      else m.transient = 0;
      o.onEvent({ type: "chapter-done", slug, chapterId: ch.id, result });
      if (m.transient >= TRANSIENT_STREAK) {
        // A long outage: stop here and leave the rest chua-tai, instead of turning the whole story into loi-tai.
        const message = `Mất kết nối tới ${source.name}, bấm Tải tiếp để làm tiếp.`;
        lib.setStoryFetchError(storyId, message);
        o.onEvent({ type: "story-error", slug, message });
        return "stopped";
      }
      continue;
    }
    if (ch.forceOpen) {
      lib.clearForceOpen(ch.id);
      o.onEvent({ type: "chapter-done", slug, chapterId: ch.id, result });
      continue;
    }
    m.transient = 0;
    o.onEvent({ type: "chapter-done", slug, chapterId: ch.id, result });
    if (result === "bi-khoa") {
      if (++m.streak! >= LOCKED_STREAK) lib.markRestLocked(storyId, ch.position);
    } else if (result === "ok") {
      m.streak = 0;
    }
  }
}

/** Thrown inside a toc page callback to end the story quietly: its error, if any, is already recorded. */
class StoryStopped extends Error {}

/**
 * One story: the table of contents page by page, and right after each page the text of its chapters still `chua-tai`
 * (one request at a time, so a toc page and its chapters alternate). After `LOCKED_STREAK` locked chapters in a row no
 * chapter page is opened any more: the chapters after them, and those later toc pages add, are inferred `bi-khoa`.
 */
async function downloadStory(lib: Library, source: Source, w: Work, ctx: SourceCtx, o: RunOptions, stopped: Set<string>): Promise<void> {
  const { slug, storyId } = w;
  const fail = (e: unknown) => {
    lib.setStoryFetchError(storyId, (e as Error).message);
    stopped.add(source.id);
    o.onEvent({ type: "story-error", slug, message: (e as Error).message });
  };
  const memo: DrainMemo = { streak: null, transient: 0 }; // the streaks go on across toc pages
  try {
    if (!w.tocDone) {
      o.onEvent({ type: "story-start", slug, phase: "toc" });
      try {
        await source.toc(w.sourceUrl, ctx, async (entries, page, pages) => {
          if (o.signal.aborted) return;
          if (!storyExists(lib, storyId)) throw new Error("Truyện đã bị xoá.");
          lib.appendTocEntries(storyId, entries);
          o.onEvent({ type: "toc-page", slug, page, pages });
          if ((await drainPending(lib, source, w, ctx, o, memo)) === "stopped") throw new StoryStopped();
        });
      } catch (e) {
        if (e instanceof StoryStopped) {
          if (storyExists(lib, storyId) && lib.storyById(storyId).fetch_error) stopped.add(source.id);
          return;
        }
        // The client has already retried. Without a persisted error the next tick would restart the toc from page 1 for ever;
        // "Tải tiếp" clears it. Only this story stops: the next one may be fine.
        if (!o.signal.aborted && (e instanceof SourceTransient || e instanceof SourceNotFound) && storyExists(lib, storyId)) {
          lib.setStoryFetchError(storyId, e.message);
          o.onEvent({ type: "story-error", slug, message: e.message });
          return;
        }
        throw e;
      }
      if (o.signal.aborted || !storyExists(lib, storyId)) return;
      lib.markTocDone(storyId);
    }
    if (lib.nextPendingChapter(storyId)) {
      o.onEvent({ type: "story-start", slug, phase: "text" });
      if ((await drainPending(lib, source, w, ctx, o, memo)) === "stopped") {
        // A long outage ended the story for this source: do not hammer it with the next story.
        if (storyExists(lib, storyId) && lib.storyById(storyId).fetch_error) stopped.add(source.id);
        return;
      }
    }
    o.onEvent({ type: "story-done", slug });
  } catch (e) {
    if (o.signal.aborted) return;
    if (isStop(e)) {
      if (storyExists(lib, storyId)) fail(e);
      return;
    }
    throw e;
  }
}
