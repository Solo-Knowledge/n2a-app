// Downloading the chapters of a story one by one: what the download (downloads.ts) and the check (source-check.ts) share.
// It imports neither of them.
import { SourceLayoutChanged } from "../sources/errors";
import type { Source, SourceCtx } from "../sources/types";
import type { Library } from "./library";
import { type StopKind, sourceStopOf } from "./source-stop";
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
  | { type: "source-stop"; source: string; slug: string; kind: StopKind; message: string; retryAt: number | null; status: number | null }
  | { type: "wait"; slug: string; attempt: 1 | 2; until: number; status: number | null }
  | { type: "idle" };

export type FetchOptions = { signal: AbortSignal; onEvent: (e: DownloadEvent) => void };

/** Consecutive locked chapters after which the rest of the story is taken as locked without opening it. */
export const LOCKED_STREAK = 5;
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

/** Locked chapters right before `position`, so a resumed run keeps counting the streak. */
function lockedBefore(lib: Library, storyId: number, position: number): number {
  let n = 0;
  for (const r of lib.db.all("SELECT fetch_state AS f FROM chapters WHERE story_id = ? AND position < ? ORDER BY position DESC LIMIT ?", storyId, position, LOCKED_STREAK)) {
    if (r.f !== "bi-khoa") break;
    n++;
  }
  return n;
}

/** The locked streak of one story, kept across the calls of `drainPending` for its toc pages. */
export type DrainMemo = { streak: number | null };

/**
 * Downloads the chapters still `chua-tai` (with `chosenOnly`, only those the user chose), one request at a time,
 * keeping the locked streak, and yields after each chapter. Returns "stopped" on an abort or when the story is gone.
 * A chapter with `force_open` is always opened: it does not count in the streak, it is not marked locked without a
 * request, and it loses the mark once done, locked or failed. A 404, an empty or too short page make the chapter
 * `loi-tai` and the download goes on. An error that stops the source is thrown: the chapter stays `chua-tai` (and
 * keeps `force_open`), except for a changed layout, which makes it `loi-tai` first so that resuming goes past it.
 */
export async function* drainPending(
  lib: Library,
  source: Source,
  story: { storyId: number; slug: string },
  ctx: SourceCtx,
  o: FetchOptions,
  memo: DrainMemo = { streak: null },
  chosenOnly = false,
): AsyncGenerator<void, "done" | "stopped"> {
  const { storyId, slug } = story;
  const m = memo;
  for (;;) {
    if (o.signal.aborted || !storyExists(lib, storyId)) return "stopped";
    const ch = lib.nextPendingChapter(storyId, chosenOnly);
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
      if (o.signal.aborted || !storyExists(lib, storyId)) return "stopped";
      const layout = e instanceof SourceLayoutChanged;
      if (sourceStopOf(e) && !layout) throw e;
      lib.setFetchState(ch.id, "loi-tai", (e as Error).message);
      if (ch.forceOpen) lib.clearForceOpen(ch.id);
      o.onEvent({ type: "chapter-done", slug, chapterId: ch.id, result: "loi-tai" });
      if (layout) throw e;
      yield;
      continue;
    }
    if (ch.forceOpen) lib.clearForceOpen(ch.id);
    o.onEvent({ type: "chapter-done", slug, chapterId: ch.id, result });
    if (!ch.forceOpen) {
      if (result === "bi-khoa") {
        if (++m.streak! >= LOCKED_STREAK) lib.markRestLocked(storyId, ch.position);
      } else if (result === "ok") {
        m.streak = 0;
      }
    }
    yield;
  }
}
