# Task 1 report: Schema 11
- Added MIGRATIONS step 2 (10 -> 11) in src/core/library/store.ts: spec 4.1 columns, minus stories.new_chapters, plus chapters.is_new/force_open, table source_removed, backfill UPDATEs.
- Added makeV10Library (test-helpers.ts); open.test.ts: new test.each([false,true]) for 10 -> 11, hard-coded 10 replaced by SCHEMA_VERSION.
- scripts/smoke.mjs now checks 9 -> 11 and auto_check === 1 (v10Facts in scripts/e2e/lib/lib-tools.ts selects auto_check).
- RED: new test failed (user_version 10, expected 11). GREEN: open+multiprocess 16/16; full vitest 821/821; typecheck clean; smoke OK.
- Concerns: none.
