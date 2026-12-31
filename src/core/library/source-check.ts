// Checking a story saved from a source against it (spec phase 6b): the table of contents, new chapters, the lock wall.
import { SourceLayoutChanged, SourceNotFound } from "../sources/errors";
import type { Source, SourceCtx, TocEntry } from "../sources/types";
import { acceptChapterText, drainPending, type FetchOptions, LOCKED_STREAK, storyExists, type SyncSummary } from "./chapter-fetch";
import { InputError } from "./errors";
import type { Library } from "./library";
import { AUTO_AUDIO_CAP, type SyncDecision } from "./source-sync";
import { sourceStopOf } from "./source-stop";
import { normalizeStoredText } from "./stored-text";

/** Toc pages a check has read, per story, so a check stopped by an error or by other work reads on where it was. */
export type TocCache = Map<number, { at: number; pages: number; read: Map<number, TocEntry[]> }>;
/** Pages older than this are read again. */
export const TOC_CACHE_MS = 24 * 60 * 60 * 1000;

export type CheckOptions = FetchOptions & { tocCache: TocCache };

/** The cache entry of a story for a toc of `pages` pages: dropped when too old; on a new page count the old last page is read again. */
function cacheFor(lib: Library, cache: TocCache, storyId: number, pages: number) {
  let c = cache.get(storyId);
  if (c && lib.now() - c.at > TOC_CACHE_MS) c = undefined;
  if (!c) {
    c = { at: lib.now(), pages, read: new Map() };
    cache.set(storyId, c);
  } else if (c.pages !== pages) {
    c.read.delete(c.pages);
    for (const p of [...c.read.keys()]) if (p > pages) c.read.delete(p);
    c.pages = pages;
  }
  return c;
}

/**
 * One manual check: read the whole toc (pages already read by a check that was stopped come from `tocCache`), apply
 * it, download the new chapters, then open the locked chapters from the first one on to see whether the wall moved.
 * Yields after each toc page and each chapter. An error that stops the source is thrown: before the toc is applied
 * nothing changes and `check_wanted` stays; after it, the rest of the wall is left for the next check. A paused story
 * only gets its new chapters listed (`chua-tai`): nothing is downloaded and the wall is not walked. A story deleted
 * meanwhile writes nothing and throws nothing.
 */
export async function* checkStory(
  lib: Library,
  source: Source,
  story: { storyId: number; slug: string; sourceUrl: string },
  ctx: SourceCtx,
  o: CheckOptions,
): AsyncGenerator<void, void> {
  const { storyId, slug } = story;
  const gone = () => o.signal.aborted || !storyExists(lib, storyId);
  const queuedBefore = lib.autoItemCount();
  o.onEvent({ type: "check-start", slug });
  // 1. the table of contents
  const entries: TocEntry[] = [];
  const reader = await source.openToc(story.sourceUrl, ctx);
  if (gone()) return;
  const cache = cacheFor(lib, o.tocCache, storyId, reader.pages);
  for (let k = 1; k <= reader.pages; k++) {
    let es = k === 1 ? undefined : cache.read.get(k);
    if (!es) {
      const page = await reader.read(k, ctx);
      if (gone()) return;
      es = page.entries;
      cache.read.set(k, es);
    }
    cache.pages = Math.max(cache.pages, reader.pages);
    entries.push(...es);
    o.onEvent({ type: "check-page", slug, page: k, pages: reader.pages });
    yield;
    if (gone()) return;
  }

  // 2. apply it
  const maxBefore = lib.db.get("SELECT COALESCE(MAX(id), 0) AS n FROM chapters")!.n as number;
  const autoStory = lib.storyById(storyId).auto_audio === 1;
  const applied = await lib.applyToc(storyId, entries, source.name);
  o.tocCache.delete(storyId);
  if ("untrusted" in applied) {
    if (!storyExists(lib, storyId)) return;
    lib.setStoryFetchError(storyId, applied.untrusted);
    o.onEvent({ type: "story-error", slug, message: applied.untrusted });
    return;
  }
  let budget = autoStory ? AUTO_AUDIO_CAP - (applied.added - applied.skippedAudio) : 0;
  let skippedAudio = applied.skippedAudio;
  let addedLocked = 0;
  let unlocked = 0;

  if (!gone() && !lib.storyById(storyId).paused) {
    // 3. the new chapters
    if ((yield* drainPending(lib, source, story, ctx, o)) === "stopped") return;
    addedLocked = lib.db.get("SELECT COUNT(*) AS n FROM chapters WHERE story_id = ? AND id > ? AND fetch_state = 'bi-khoa'", storyId, maxBefore)!.n as number;

    // 4. the lock wall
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
          yield;
          continue;
        }
        if (e instanceof SourceLayoutChanged) lib.setFetchState(w.id, "loi-tai", e.message); // the next check goes past it
        throw e;
      }
      if (gone()) return;
      if (r.kind === "locked") {
        lib.noteStillLocked(w.id);
        streak++;
        yield;
        continue;
      }
      streak = 0;
      const text = normalizeStoredText(r.text);
      const why = acceptChapterText(text);
      if (why) {
        lib.setFetchState(w.id, "loi-tai", why);
        yield;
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
      yield;
    }
  }
  if (gone()) return;

  // 5. done
  o.onEvent({
    type: "check-done",
    slug,
    summary: {
      added: applied.added, addedLocked, unlocked, retitled: applied.retitled, gone: applied.gone, back: applied.back,
      reordered: applied.reordered, queued: lib.autoItemCount() - queuedBefore, skippedAudio,
    },
  });
}

/**
 * Content sync: for each `sync_wanted` chapter in position order, reads the page and applies it by the sync table
 * (`Library.applyToc`-style conditional writes, never over an edit made meanwhile), yielding after each chapter.
 * Locked, missing or unacceptable pages keep the text. An error that stops the source is thrown and keeps the flag of
 * the chapter in hand and of those not done, as an abort does; a deleted story writes nothing.
 */
export async function* syncStory(
  lib: Library,
  source: Source,
  story: { storyId: number; slug: string },
  ctx: SourceCtx,
  o: FetchOptions,
): AsyncGenerator<void, void> {
  const { storyId, slug } = story;
  const gone = () => o.signal.aborted || !storyExists(lib, storyId);
  const total = lib.db.get("SELECT COUNT(*) AS n FROM chapters WHERE story_id = ? AND sync_wanted = 1 AND fetch_state IS NULL AND source_url IS NOT NULL", storyId)!.n as number;
  const sum: SyncSummary = { total, updated: 0, outdatedAudio: 0, conflicts: 0, same: 0, locked: 0, failed: 0 };
  let done = 0;
  for (;;) {
    if (gone()) return;
    const ch = lib.nextSyncChapter(storyId);
    if (!ch) break;
    let verdict: "locked" | "failed" | SyncDecision | "skipped";
    try {
      const r = await source.chapter(ch.sourceUrl, ctx);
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
      if (sourceStopOf(e)) throw e;
      // Not found, or a local write error (EPERM, EBUSY, disk full): this chapter failed, the flag is cleared below so
      // the same chapter is not read again and again.
      verdict = "failed";
    }
    if (gone()) return;
    if (verdict === "locked") sum.locked++;
    else if (verdict === "failed") sum.failed++;
    else if (verdict === "update") sum.updated++;
    else if (verdict === "conflict") sum.conflicts++;
    else sum.same++; // same, kept-edit, or skipped (edited meanwhile)
    lib.clearSyncWanted(ch.id);
    o.onEvent({ type: "sync-chapter", slug, done: ++done, total });
    yield;
  }
  o.onEvent({ type: "sync-done", slug, summary: sum });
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
