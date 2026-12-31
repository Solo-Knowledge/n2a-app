# Task 8 report

Commit: 1c5782f `feat(ui): nút Dừng, Tiếp tục, Tải nội dung và câu báo rõ lý do`

## Done
- `view.ts`: `FetchLineStory`, `FetchLine`, `fetchLine`, `fetchProgress`, `stopText` (exact texts of the brief), plus `downloadQueuedMessage`, `canTick`, `stoppedBadge`, `waitNote`. `sourceWorkText` "check" with no page count now says "Kiểm mục lục" (was "Kiểm mục lục 0/0").
- `fetchLine` order: running/waiting (`d` present and no `fetchError`/`sourceStop`) → user paused (wins over source stop and fetchError; if the user asked a check or picked chapters after the pause, "Đang chờ tới lượt" + Dừng) → `fetchError` (always shown, even without work) → no work = null → source stop → "Đang chờ tới lượt". Work = toc not done, pending chapters, `checkWanted` or `selectedPending`.
- Running texts: toc "Đang tải mục lục k/n" (page from `d`, else `tocNext-1/tocPages`, no count when unknown); text "Đang tải chương X/total" with X = total − pending + 1 (DownloadStatus has no done/total for text); check/sync = `sourceWorkText` with "Đang " and a lowercased first letter ("Đang kiểm mục lục 3/12", "Đang đồng bộ 12/20"). Wait: status 429 → "giới hạn lượt tải", anything else → "Không kết nối được".
- `fetchProgress` toc part: pages read = `tocNext - 1`; `tocPages` null → "Mục lục chưa tải xong".
- `StoryScreen.tsx`: one `.fetch-state` block (`role="status"`, error `role="alert"`) replaces `tocLine`, `fetch-alert` and the old Dừng line; error also shows `fetchProgress`; button Dừng (`Square`, `pauseStory`) or Tiếp tục (`Play`, `resumeFetch`). "N chương lỗi · Thử lại" kept as its own line. Check line shown only when `fetchLine` is null. "Tự kiểm mỗi ngày". Kiểm tra chương mới not disabled by pause. Selection bar: "Tải nội dung" (sourced stories) → `downloadChapters`, message via `downloadQueuedMessage`, warn when N = 0, selection cleared. Source stories now tick chapters with no text (`canTick`: fetch not null, sourceUrl, not gone) so they can be downloaded; "Tạo audio" on a mixed selection already skips them (`noText`).
- `ChapterDrawer.tsx`: `chua-tai` chapter (with sourceUrl, not gone) gets primary "Tải chương này"; locked keeps "Thử mở lại".
- `LibraryScreen.tsx`: card pill "Đang dừng" (warn for paused, err for error) instead of "Đang tải"; top rows per stopped source with `waitingChecks > 0`: `stopText · còn N truyện chưa kiểm` + "Tiếp tục kiểm tra" (`resumeSource`).
- `src/main/api.ts` `overview`: each story gets `fetch` = the `FetchLineStory` fields from `showStory` (pass-through only, needed for the card badge).
- `StoryDetail.tsx`: save error shown in the pane (`role="alert"`) with "Thử lại" instead of a toast; cleared on a new story/retry.
- `JobsScreen.tsx`: download row adds "· chờ thử lại lần k/2 lúc HH:MM" when `wait` is set.
- `styles.css`: `.fetch-state` (tones run/wait/paused/error), `.source-stops`.

## Tests
- RED seen (functions missing), then GREEN. `npm run typecheck` clean; `npx vitest run`: 1563 passed, 1 skipped (includes style-guard); `npm run build:app` OK. No visual check done (cannot run the UI here).

## Concerns
- A `chua-tai` chapter that is gone from the source counts in `fetchCounts.pending`, so such a story would show "Đang chờ tới lượt" forever (fetchCounts does not exclude `gone_at`). Fix would be in core (`fetchCounts`) — not done.
- "Chọn tất cả N chương khớp bộ lọc" still uses `chapterIds` (text-only), while page ticks now include undownloaded chapters of source stories.
- Running toc progress while chapters drain between toc pages still reads "Đang tải mục lục k/n" (DownloadStatus keeps phase toc).
- E2e flows not run here (Task 9); `.source-line` class kept on the status text so `source-check.mjs` selectors still match.

## Fix round 1 (commit 1e6f89b)
- Important: `Library.fetchCounts` now also returns `waiting` = `chua-tai` chapters with `gone_at IS NULL` (`pending` unchanged, so the SegmentBar and Jobs progress stay as before). `DownloadStatus.counts` and `FetchLineStory.fetchCounts` carry `waiting`; `fetchLine` uses it for "work left" and for "Đang tải chương X/total" (X = total − waiting + 1). Tests: `library.test.ts` (gone `chua-tai` is pending, not waiting; `fetchSummary` too), `view.test.ts` (gone-only story → null; running number).
- Minor 1: the tick rule moved to core: `isTickable(c, sourced)` in `story-page.ts` (replaces renderer `canTick`), `storyPage` chapters carry `tickable`, `Library.chapterIds(slug, filter, { tick })` and IPC `chapterIds(slug, filter, tick?)` (boolean checked). "Chọn tất cả N chương khớp bộ lọc" asks with `tick = true`, so it matches the page ticks. Tests: `story-page.test.ts` (`isTickable` pure; `chapterIds` with tick on a source story = the page's tickable rows, 5 vs 2).
- typecheck clean; vitest 1566 passed, 1 skipped; build:app OK.
