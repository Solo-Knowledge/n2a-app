# Task 4 report

Commit: 014ca99 `feat(library): dừng nguồn ngay khi thử lại không được, việc người dùng chọn chen lên trước`

## Done
- `chapter-fetch.ts`: `drainPending` is an `AsyncGenerator<void, "done"|"stopped">`, yields after each chapter; new arg `chosenOnly` (uses `Library.nextPendingChapter(storyId, chosenOnly)`, which now filters `force_open = 1`). Stop errors (`sourceStopOf`) are thrown, chapter stays `chua-tai` and keeps `force_open`; `SourceLayoutChanged` first makes the chapter `loi-tai` (clears `force_open`) then throws; 404/empty/short = `loi-tai`, go on. `TRANSIENT_STREAK`, `memo.transient`, `isStop` removed. `DownloadEvent` gains `source-stop` and `wait` exactly as in the brief.
- `source-check.ts`: `TocCache`, `TOC_CACHE_MS`, `CheckOptions = FetchOptions & { tocCache }`. `checkStory`/`syncStory` are generators. Check: page 1 always from `openToc`; other pages reused from cache unless older than 24 h; on a new page count the old last page (and pages past the new end) are dropped; cache entry deleted after `applyToc`. Toc errors are thrown (no `check_error`, `check_wanted` kept, `checked_at` untouched). Paused story: toc applied, new chapters left `chua-tai`, no drain, no wall, still `check-done`. Wall: 404 = loi-tai + streak; layout = loi-tai then throw; other stops throw (rest of wall left for next check). Sync: stop errors thrown before `clearSyncWanted` (chapter in hand keeps its flag); transient streak removed.
- `downloads.ts`: scheduler as in the brief (active map, idle set, RANK selected<check<download<tail<sync, then `sourceWork` order; an already started piece wins ties). Per-piece ctx with `onWait` -> `wait` event with slug. Errors: abort -> return; `SourceNotFound` -> story `fetch_error` + `story-error`, drop that story's generators; stop -> `setSourceStop` + `source-stop`, layout also `fetch_error` + `story-error`, drop all generators of the source; other -> `story-error`, idle. Active pieces are dropped when their story is gone / in error / source stopped or disabled / (download, tail) paused. `finally` calls `return()` on what is left. `downloadStory`: `selected` drains only `force_open = 1` chapters (controller ruling), nothing else, no toc. Otherwise resumes: `toc_next > 1` drains pending first, `openToc`, reads from `toc_next` (`setTocProgress(k+1, pages)` after each `appendTocEntries`), `markTocDone` at the end.
- `library.ts`: `nextPendingChapter(storyId, chosenOnly = false)`; `setCheckError` removed (unused).
- `controller.ts` (minimal, for typecheck): keeps a `TocCache` per library in a `WeakMap` and passes it; `source-stop` also clears progress and emits `changed`. `index.ts` exports `type TocCache`.

## Decisions beyond the brief
- Resume position: if `toc_next == toc_pages + 1` (old last page fully read), the old last page is read again (the toc may have grown inside it), then the new pages. If the start page is past the new page count, read from page 1. "Middle page with nothing new" restart applies only to the first page read when resuming at the remembered page, and only once.
- Untrusted toc in a check: sets the story's `fetch_error` only, no longer stops the source.
- A changed layout on a lock-wall chapter makes it `loi-tai` (as in downloads) so the next check goes past it.
- `check-error` event type kept in the union (no longer emitted) for the controller/UI until Tasks 7/8.

## Tests
- RED shown first (generators not async iterable, new assertions failing).
- New/updated tests in `downloads.test.ts` and `source-check.test.ts` per brief list (plus "toc that grew while stopped", "chapter lost to the network"). TRANSIENT_STREAK tests removed; refused/layout/transient-toc tests updated to source stops.
- `npm run typecheck` clean; `npx vitest run src/core src/main`: 83 files, 1377 passed, 1 skipped.

## Concerns
- oplog `eventLogEntry` does not log `source-stop`/`wait` yet (Task 7 per plan).
- Renderer still shows `checkError` / "Tải tiếp" (Task 8).
- A manual check and a download of the same story can interleave (check rank is higher); `nextPendingChapter` re-reads the DB so no chapter is fetched twice.
