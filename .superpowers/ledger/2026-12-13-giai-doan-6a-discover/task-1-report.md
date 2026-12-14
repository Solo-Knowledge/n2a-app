# Task 1 report
Status: DONE_WITH_CONCERNS. typecheck green; vitest 701/701 passed.
- store.ts: MIGRATIONS exported, 2nd entry = spec 4.1 SQL; SCHEMA_VERSION 10. Added createDbAtStep (test helper) since only store.ts may import node:sqlite.
- test-helpers.ts: makeV9Library(root, seed(db: Db), {wal}) - seed gets the Db wrapper, not DatabaseSync (boundary rule).
- library.ts: ChapterStatus fetch/fetchError/fetchInferred; storyInfo source/tocDone/fetchError/fetchCounts (one GROUP BY); createJob filters fetch_state in all 4 branches, returns noText, shares keys/active, InputError "... chưa có nội dung." when nothing with text; updateChapter clears fetch_state/fetch_error.
- worker.ts: chapter with fetch_state -> item 'loi', "Chương chưa có nội dung."
- UI: view.ts jobCreatedMessage(r, range?) (jobId optional), used in StoryScreen job()/rangeJob (e2e range-job text kept).
- Tests added in open/jobs/library/view tests. Perf test (3635 chapters) passes < 1s, provider built once.
Concerns: createJob with `chapters` list now gives job chapters in the caller's order (deduped), same as before. LibraryScreen/JobsScreen messages not changed to show noText (not in brief).
