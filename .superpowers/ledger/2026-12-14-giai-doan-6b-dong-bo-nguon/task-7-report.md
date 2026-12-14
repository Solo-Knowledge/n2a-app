# Task 7 report
- library.ts: `sourceWork()` replaces `downloadWork()` (removed; sourced.test.ts updated); added requestCheck, flagDueChecks, stopSourceWork, setSourceOptions, markNewSeen, retryLocked, restoreRemoved; hand-made story -> InputError("Truyện này không lấy từ nguồn.").
- downloads.ts: runDownloads picks from sourceWork() every turn, skipped keyed `${storyId}:${kind}`, dispatches download/check/sync; after check/sync, a story left with fetch_error stops the source for this run.
- Tests (downloads.test.ts, sourced.test.ts): all 8 brief tests, incl. Review Focus 4 (disabled source: no calls, flags kept, resumes).
- Full vitest 879 pass, typecheck clean.
Notes: flagDueChecks counts only stories newly flagged (check_wanted = 0); requestCheck/restoreRemoved require toc_done; retryLocked refuses a chapter that is not bi-khoa.
