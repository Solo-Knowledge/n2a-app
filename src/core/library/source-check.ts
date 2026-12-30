// Checking a story saved from a source against it (spec phase 6b): the table of contents, new chapters, the lock wall.
import { SourceNotFound, SourceTransient } from "../sources/errors";
import type { Source, SourceCtx, TocEntry } from "../sources/types";
import { acceptChapterText, drainPending, isStop, LOCKED_STREAK, type RunOptions, storyExists, TRANSIENT_STREAK } from "./downloads";
import { InputError } from "./errors";
import type { Library } from "./library";
import { AUTO_AUDIO_CAP, type SyncDecision } from "./source-sync";
import { normalizeStoredText } from "./stored-text";

export type CheckSummary = { added: number; addedLocked: number; unlocked: number; retitled: number; gone: number; back: number; reordered: boolean; queued: number; skippedAudio: number };
export type SyncSummary = { total: number; updated: number; outdatedAudio: number; conflicts: number; same: number; locked: number; failed: number };

/**
 * One check: read the toc, apply it, download the new chapters, then open the locked chapters from the first one on to
 * see whether the wall moved. An abort before the toc is applied changes nothing and keeps `check_wanted`; after it,
 * the applied part stays (`applyToc` cleared the request) and the new chapters are left `chua-tai` for the normal
 * download. A story deleted meanwhile writes nothing and throws nothing.
 */
export async function checkStory(
  lib: Library,
  source: Source,
  story: { storyId: number; slug: string; sourceUrl: string },
  ctx: SourceCtx,
  o: Pick<RunOptions, "signal" | "onEvent">,
): Promise<void> {
  const { storyId, slug } = story;
  const gone = () => o.signal.aborted || !storyExists(lib, storyId);
  const stop = (e: Error) => {
    lib.setStoryFetchError(storyId, e.message);
    o.onEvent({ type: "story-error", slug, message: e.message });
  };
  const queuedBefore = lib.autoItemCount();
  try {
    o.onEvent({ type: "check-start", slug });
    // 1. the table of contents
    const entries: TocEntry[] = [];
    try {
      await source.toc(story.sourceUrl, ctx, async (es, page, pages) => {
        if (gone()) return;
        entries.push(...es);
        o.onEvent({ type: "check-page", slug, page, pages });
      });
    } catch (e) {
      if (gone()) return;
      if (e instanceof SourceTransient || e instanceof SourceNotFound) {
        lib.setCheckError(storyId, e.message);
        o.onEvent({ type: "check-error", slug, message: e.message });
        return;
      }
      throw e;
    }
    if (gone()) return;

    // 2. apply it
    const maxBefore = lib.db.get("SELECT COALESCE(MAX(id), 0) AS n FROM chapters")!.n as number;
    const autoStory = lib.storyById(storyId).auto_audio === 1;
    const applied = await lib.applyToc(storyId, entries, source.name);
    if ("untrusted" in applied) {
      stop(new Error(applied.untrusted));
      return;
    }
    let budget = autoStory ? AUTO_AUDIO_CAP - (applied.added - applied.skippedAudio) : 0;
    let skippedAudio = applied.skippedAudio;

    // 3. the new chapters
    if ((await drainPending(lib, source, story, ctx, o)) === "stopped") return;

    const addedLocked = lib.db.get("SELECT COUNT(*) AS n FROM chapters WHERE story_id = ? AND id > ? AND fetch_state = 'bi-khoa'", storyId, maxBefore)!.n as number;

    // 4. the lock wall
    let unlocked = 0;
    let streak = 0;
    for (const w of lib.lockWall(storyId)) {
      if (streak >= LOCKED_STREAK) break;
      if (gone()) return;
      let r;
      try {
        r = await source.chapter(w.sourceUrl, ctx);
      } catch (e) {
        if (gone()) return;
        if (e instanceof SourceNotFound) {
          // That chapter only, as in the download: stopping here would meet the same page first on every check. It
          // counts towards the streak so that a source answering 404 everywhere does not make the walk open them all.
          lib.setFetchState(w.id, "loi-tai", e.message);
          streak++;
          continue;
        }
        if (e instanceof SourceTransient) {
          lib.setCheckError(storyId, e.message);
          o.onEvent({ type: "check-error", slug, message: e.message });
          return;
        }
        throw e;
      }
      if (gone()) return;
      if (r.kind === "locked") {
        lib.noteStillLocked(w.id);
        streak++;
        continue;
      }
      streak = 0;
      const text = normalizeStoredText(r.text);
      const why = acceptChapterText(text);
      if (why) {
        lib.setFetchState(w.id, "loi-tai", why);
        continue;
      }
      let auto = false;
      if (autoStory) {
        if (budget > 0) {
          budget--;
          auto = true;
        } else skippedAudio++;
      }
      lib.markUnlocked(w.id, auto);
      if (!(await lib.storeFetchedText(w.id, text))) return;
      unlocked++;
    }

    // 5. done
    o.onEvent({
      type: "check-done",
      slug,
      summary: {
        added: applied.added, addedLocked, unlocked, retitled: applied.retitled, gone: applied.gone, back: applied.back,
        reordered: applied.reordered, queued: lib.autoItemCount() - queuedBefore, skippedAudio,
      },
    });
  } catch (e) {
    if (gone()) return;
    if (isStop(e)) {
      stop(e as Error);
      return;
    }
    throw e;
  }
}

/**
 * Content sync: for each `sync_wanted` chapter in position order, reads the page and applies it by the sync table
 * (`Library.applyToc`-style conditional writes, never over an edit made meanwhile). Locked, missing or unacceptable
 * pages keep the text. An abort keeps the flag of the chapters not done; a deleted story writes nothing.
 */
export async function syncStory(
  lib: Library,
  source: Source,
  story: { storyId: number; slug: string },
  ctx: SourceCtx,
  o: Pick<RunOptions, "signal" | "onEvent">,
): Promise<void> {
  const { storyId, slug } = story;
  const gone = () => o.signal.aborted || !storyExists(lib, storyId);
  const total = lib.db.get("SELECT COUNT(*) AS n FROM chapters WHERE story_id = ? AND sync_wanted = 1 AND fetch_state IS NULL AND source_url IS NOT NULL", storyId)!.n as number;
  const sum: SyncSummary = { total, updated: 0, outdatedAudio: 0, conflicts: 0, same: 0, locked: 0, failed: 0 };
  let done = 0;
  let transient = 0; // consecutive chapters that failed because the source cannot be reached
  try {
    for (;;) {
      if (gone()) return;
      const ch = lib.nextSyncChapter(storyId);
      if (!ch) break;
      let verdict: "locked" | "failed" | SyncDecision | "skipped";
      try {
        const r = await source.chapter(ch.sourceUrl, ctx);
        transient = 0;
        if (gone()) return;
        if (r.kind === "locked") verdict = "locked";
        else {
          const text = normalizeStoredText(r.text);
          if (acceptChapterText(text)) verdict = "failed";
          else {
            const hadAudio = lib.db.get("SELECT audio_file FROM chapters WHERE id = ?", ch.id)?.audio_file != null;
            verdict = await lib.applySyncedText(ch.id, text, ch.textHash);
            if (verdict === "update" && hadAudio) sum.outdatedAudio++;
          }
        }
      } catch (e) {
        if (gone()) return;
        if (isStop(e)) throw e;
        // Not found, unreachable, or a local write error (EPERM, EBUSY, disk full): this chapter failed, the flag is
        // cleared below so the same chapter is not read again and again.
        verdict = "failed";
        transient = e instanceof SourceTransient ? transient + 1 : 0;
        if (transient >= TRANSIENT_STREAK) {
          // A long outage: stop here and keep the flags of the chapters not done, instead of burning all of them.
          const message = `Mất kết nối tới nguồn, bấm Tải tiếp để làm tiếp.`;
          lib.setStoryFetchError(storyId, message);
          o.onEvent({ type: "story-error", slug, message });
          return;
        }
      }
      if (gone()) return;
      if (verdict === "locked") sum.locked++;
      else if (verdict === "failed") sum.failed++;
      else if (verdict === "update") sum.updated++;
      else if (verdict === "conflict") sum.conflicts++;
      else sum.same++; // same, kept-edit, or skipped (edited meanwhile)
      lib.clearSyncWanted(ch.id);
      o.onEvent({ type: "sync-chapter", slug, done: ++done, total });
    }
    o.onEvent({ type: "sync-done", slug, summary: sum });
  } catch (e) {
    if (gone()) return;
    if (isStop(e)) {
      lib.setStoryFetchError(storyId, (e as Error).message);
      o.onEvent({ type: "story-error", slug, message: (e as Error).message });
      return;
    }
    throw e;
  }
}

/** "Dùng bản từ nguồn": one interactive read, then the source text replaces the chapter's. */
export async function takeFromSource(lib: Library, source: Source, chapterId: number, ctx: SourceCtx): Promise<void> {
  const ch = lib.chapterRow(chapterId);
  if (!ch.source_url) throw new InputError("Chương này không lấy từ nguồn.");
  const r = await source.chapter(ch.source_url as string, ctx);
  if (r.kind === "locked") throw new InputError("Chương này nay bị khoá ở nguồn, không lấy được bản nguồn.");
  const text = normalizeStoredText(r.text);
  const why = acceptChapterText(text);
  if (why) throw new InputError(why);
  await lib.replaceWithSource(chapterId, text);
}
