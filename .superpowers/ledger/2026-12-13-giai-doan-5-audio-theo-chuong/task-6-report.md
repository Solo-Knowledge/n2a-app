# Task 6 report: chapter-range jobs (core + IPC)

Status: DONE. Commit: f6295bc `feat(jobs): tạo job audio theo khoảng chương, bỏ qua chương đã có audio`

## Changes
- `src/core/library/library.ts` `createJob`: new `range?: { from; to }` mode (needs `story`, otherwise InputError "Cần chọn truyện để tạo job theo khoảng chương."). Validates `Number.isInteger(from/to)`, `1 <= from <= to <= N` → else `InputError("Khoảng chương không hợp lệ: <from>–<to> (truyện có N chương).")`. Takes chapters `position BETWEEN from AND to`, computes `chapterStatus` per chapter (one `settingsRow` + `cacheInUse` for the batch), keeps `state !== "co-audio"`; none left → `InputError("Các chương <from>–<to> đều đã có audio.")`; else `createJobFrom(ids)` (same skipped/other-job behaviour) + `alreadyDone = rows - ids`. Return type is now explicit; other modes return `alreadyDone: 0`. `retryFailed` (also via `createJobFrom`) is unchanged and has no `alreadyDone`.
- `src/main/api.ts`: `createRangeJob(story, from, to)` → `str`/`int` checks → `lib().createJob({ story, range })`.
- `src/shared/ipc.ts`, `src/renderer/src/api.ts`: no edit needed — `Bridge.invoke` is generic and the renderer `Remote` type is derived from `Api`, so `api.createRangeJob` is typed automatically.

## Tests
`src/core/library/jobs.test.ts` new `describe("range jobs")`: 2–5 takes 2,4,5 / alreadyDone 1; lech + mat-file included; all-audio InputError (exact message); `test.each` bad ranges [0,2],[3,2],[1,6],[1.5,2],[NaN,2] (exact message, no job created); range needs story; skips chapters in another unfinished job (reason identical to createJobFrom); alreadyDone at creation time only (rate change after creation: chapter 3 not in job, not rendered, ends `lech`; other 4 run); other modes report alreadyDone 0.
`src/main/controller.test.ts`: `createRangeJob goes through to the library` (success, library error message passed through, bad types rejected).

### RED
- `npx vitest run src/core/library/jobs.test.ts -t "range job|alreadyDone 0"` → 11 failed (e.g. "expected [1,2,3,4,5] to deeply equal [2,4,5]", "expected function to throw", "expected undefined to be 1"). ("range job needs a story" already passed: existing path threw InputError.)
- `npx vitest run src/main/controller.test.ts -t createRangeJob` → failed "Lệnh không hợp lệ: createRangeJob".

### GREEN
- Same jobs filter → 12 passed; controller filter → 1 passed.
- `npm run typecheck` clean; `npx vitest run` → 51 files, 680 tests passed.

## Concerns
None. Note: the "range needs a story" message is my own wording (brief gave none).
