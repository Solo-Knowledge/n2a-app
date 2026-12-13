# Task 2 report: schema merged into version 9, LibraryTooOld

Status: DONE_WITH_CONCERNS
Commit: 02643f8 `feat(library): gộp schema thành phiên bản 9, từ chối thư viện cũ (LibraryTooOld)`

## What changed
- `src/core/library/store.ts`: `BASE_VERSION = 9`; `MIGRATIONS` has one entry, the `CREATE TABLE`s of the schema after the old 8 steps (settings with `provider NOT NULL DEFAULT 'edge'`, `work_keep_hours NOT NULL DEFAULT 48`, no `notice`; stories with `provider`, `description`; chapters with the 7 `work_*` columns; `video_*`/`bg_*` kept; no `listen_positions`). `SCHEMA_VERSION = BASE_VERSION + MIGRATIONS.length - 1` (= 9). `migrate` loops `v` from `max(known, BASE_VERSION - 1)` to `SCHEMA_VERSION`, applying `MIGRATIONS[v - (BASE_VERSION - 1)]`, still re-reading `user_version` in the write tx. `openDb`: after the read-only `readVersion`, `> SCHEMA_VERSION` → `LibraryTooNew`, `0 < v < BASE_VERSION` → `LibraryTooOld` (before any write connection is opened).
- New `enableWal(raw)` in `store.ts`: retries `PRAGMA journal_mode = WAL` on SQLITE_BUSY for up to 5 s (20 ms sync sleeps). Needed because the CB-04 multiprocess test now races two processes on an empty `library.db`, and SQLite returns BUSY on the journal-mode switch without calling the busy handler. Without it the test failed ("database is locked" thrown at the WAL pragma, seen in two runs); with it, 3/3 runs passed.
- `errors.ts`: `LibraryTooOld` (`code = "LibraryTooOld"`, exact message from the plan), added to `ErrorCode`, `LibraryErrorLike`, `errorCode`. `index.ts` exports `BASE_VERSION` as well.
- `takeNotice` removed from `Library`, `src/main/api.ts`, `App.tsx` (its effect) and its controller test. `src/renderer/src/api.ts` needed no edit (types come from main's api).
- `src/shared/ipc.ts`: `AppState` gets `{ kind: "too-old"; path: string }`. `controller.ts`: `LibraryTooOld` → `too-old`; `retryOpen` also retries `too-old`. `Setup.tsx`: `too-old` block with the `<h2>` message and `<p>{state.path}</p>`; the button reads "Chọn thư viện khác".
- Tests: `open.test.ts` rewritten (old-data migration tests deleted); `library.test.ts` "old library migrates to edge" deleted (plus now-unused imports); `test-helpers.ts` `dropWorkColumns` removed (no users left); `multiprocess.test.ts` CB-04 now starts from an empty `library.db` and also checks the final `user_version`; `controller.test.ts` adds `a pre-phase-5 library gives appState too-old`.

## Deviation from the brief
- The brief says to build the old DB with `new DatabaseSync` and hold the lock from "another connection". `src/boundaries/repo.test.ts` forbids `node:sqlite` outside `store.ts`, test files included. So `open.test.ts` builds it through `openDb(path, true)`, then `PRAGMA journal_mode = DELETE` (no `-wal`), `PRAGMA user_version = v`, then `BEGIN IMMEDIATE` on that same connection, which stays open for the whole check. The bytes are read while the lock is held, and the test asserts `openLibrary` throws, `initLibrary` rejects, the bytes are unchanged and there is no `library.db-wal`. The DB has the full schema, not one empty `stories` table; the check depends only on `user_version`. The controller test sets `user_version = 8` through `ctl.requireLibrary().db.run` (same pattern as the too-new test).
- Added a small unit test that checks the `LibraryTooOld` code and message.

## TDD evidence
- RED 1 (`npx vitest run src/core/library/open.test.ts`, before the implementation): 5 failed | 3 passed. `expected undefined to be 9` (BASE_VERSION), `The instanceof assertion needs a constructor but undefined was given` (LibraryTooOld ×3 for v = 1, 5, 8), `LibraryTooOld is not a constructor`.
- GREEN 1: open.test.ts 8 passed.
- RED 2 (controller): `a pre-phase-5 library gives appState too-old`: expected `{ kind: 'failed', message: 'Thư viện này được tạo bởi bản n2a cũ …' }` to equal `{ kind: 'too-old', path }`.
- RED 3 (full run after the controller change): multiprocess CB-04 `expected [ 'database is locked', undefined ]`, with the stack pointing at `PRAGMA journal_mode = WAL` in `openDb`.
- GREEN final: `npm run typecheck` OK; `npx vitest run`: 51 files, 675 tests passed.

## Concerns
- `docs/thiet-ke-he-thong.md` (around line 284) still describes the old migration steps, `settings.notice` and `takeNotice`. The brief did not list docs, so they were not touched; a later docs task (or this one in review) should update them.
- `enableWal` is a behaviour change beyond the brief (bounded retry). It is needed for the CB-04 test the brief asks for, and it also fixes two first launches racing on a new folder.
