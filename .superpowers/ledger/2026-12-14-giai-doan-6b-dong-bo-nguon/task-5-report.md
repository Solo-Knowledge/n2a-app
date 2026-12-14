# Task 5 report: checkStory

- downloads.ts: `drainPending` (module level, optional `DrainMemo` so streaks persist across toc pages in downloadStory), new events, `storyExists`/`isStop`/`RunOptions` exported; force_open honoured (not counted, not auto-marked locked; cleared after a result). `stopped` source set still updated via fetch_error check.
- library.ts: `lockWall`, `noteStillLocked`, `clearForceOpen`, `markUnlocked`, `setCheckError`, `autoItemCount`; `nextPendingChapter` returns `forceOpen`; `markRestLocked` skips force_open.
- source-check.ts: `checkStory`, `CheckSummary`, `SyncSummary` (type only, for task 7). `queued` = auto job_items count delta; `addedLocked` counted after step 3 (before the wall walk).
- fake-source.ts extracted; `entries` override added.
- Tests: source-check.test.ts (12, incl. Review Focus 1 and 3).
- Full vitest 863 pass, typecheck clean.
