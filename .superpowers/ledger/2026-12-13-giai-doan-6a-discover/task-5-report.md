# Task 5 report
- Carry-overs: tests added first in sourced.test.ts, RED (2 failed | 12 passed), then fixed in library.ts (addChapter by sourceUrl clears fetch_state/fetch_error; setFetchState guarded by `fetch_state IS NOT NULL`) -> 14 passed.
- runDownloads: I wrote the implementation before the test file (not strict TDD); RED was verified afterwards by restoring the old downloads.ts (test file fails: runDownloads is not a function / import error), then GREEN with the implementation.
- GREEN: `npm run typecheck` clean; `npx vitest run`: 56 files, 753 tests passed.
- Design: one pass per story per run (skipped set); toc transient/unknown error -> story-error event, toc_done stays 0, no fetch_error, retried next run; Refused/LayoutChanged -> stories.fetch_error + source stopped for the run; abort returns silently (no idle event); streak seeded from DB for resumed stories.
