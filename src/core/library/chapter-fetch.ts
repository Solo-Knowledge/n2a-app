// Downloading the chapters of a story one by one: what the download (downloads.ts) and the check (source-check.ts) share.
// It imports neither of them.
import { SourceLayoutChanged, SourceRefused, SourceTransient } from "../sources/errors";
import type { Source, SourceCtx } from "../sources/types";
import type { Library } from "./library";
import { normalizeStoredText } from "./stored-text";

export type CheckSummary = { added: number; addedLocked: number; unlocked: number; retitled: number; gone: number; back: number; reordered: boolean; queued: number; skippedAudio: number };
export type SyncSummary = { total: number; updated: number; outdatedAudio: number; conflicts: number; same: number; locked: number; failed: number };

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

export type FetchOptions = { signal: AbortSignal; onEvent: (e: DownloadEvent) => void };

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

/** The streaks of one story, kept across the calls of `drainPending` for its toc pages. */
export type DrainMemo = { streak: number | null; transient: number };

/**
 * Downloads the chapters still `chua-tai`, one request at a time, keeping the locked streak. "stopped" when the story
 * must stop (abort, deleted, an outage already recorded). A chapter with `force_open` is always opened: it does not
 * count in the streak, and it is not marked locked without a request. Throws `SourceRefused`/`SourceLayoutChanged`.
 */
export async function drainPending(lib: Library, source: Source, story: { storyId: number; slug: string }, ctx: SourceCtx, o: FetchOptions, memo: DrainMemo = { streak: null, transient: 0 }): Promise<"done" | "stopped"> {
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
