# Task 7 report

Commit: 1094329 `feat(app): lệnh dừng, tiếp tục, tải chương đã chọn và tự kiểm mỗi ngày`

## Done
- `api.ts`: `pauseStory(slug)` (replaces `stopSourceWork`) -> `Controller.pauseStory`: `lib.pauseStory`, drops the story's `TocCache` entry, always `stopDownloads({ io: false })` then `wakeDownloads()`. `downloadChapters(slug, ids)` -> `{ queued, skipped }`: slug must be a string and a known story (NotFound turned into InputError), `ids` a non-empty array of integers, then `selectForDownload`, wake. `sourceStops()` (in `READS`) adds the source's `name` (falls back to the id). `resumeSource(sourceId)` -> `clearSourceStop` + wake. `resumeFetch` unchanged.
- `controller.ts`: `DownloadStatus.wait` kept per story from `wait` events, deleted at the next event of that story. `source-stop` drops the progress of every story of that source (Task 4 parked minor) and still emits `changed`. `dailyChecks()` (public): `queueDailyChecks(new Date(), sourceEnabled)`, logs `downloads.daily-checks { queued }` when > 0, emits `changed` when something was queued or a stop was cleared, then wakes. Called in `tryOpen` (so `start` and `retryOpen`) and `chooseLibrary`; not in `tick()`. `scanDueChecks`, `dueScan`, `DUE_SCAN_MS` removed (also from `source-sync.ts`).
- `index.ts` `showWindow()` calls `controller.dailyChecks()`.
- `oplog.ts`: `source-stop` -> warn `{ slug, source, kind, status, retryAt, message }`; `wait` -> info `{ slug, attempt, status, until }`.
- `ipc.ts`: `DownloadStatus.wait?`.
- `library.ts`: `stopSourceWork` removed (test in `sourced.test.ts` removed; the "hand-made story" test now checks `pauseStory`). Renderer `StoryScreen.tsx` calls `api.pauseStory`.

## Bug found and fixed (beyond the brief)
`wakeDownloads` dropped a wake that came while a run was finishing (run had already read an empty `sourceWork`): `downloadChapters` right after another command's tick-wake never downloaded (test reproduced it deterministically). Now a wake during a run sets `wakeAgain`; when the run ends (not aborted) it wakes again.

## Tests
- RED seen: 8 controller tests + 1 oplog test failing before the code.
- Added in `controller.test.ts`: pauseStory (cut + reopen + resumeFetch), pauseStory one story others go on, closing while a request waits -> reopen goes on (Review Focus 2), stopped source survives reopen until resumeSource (+ sourceStops name/waitingChecks), source stop drops progress of every story of the source, downloadChapters argument checks, downloadChapters makes no audio job, downloadsStatus wait shown then dropped, dailyChecks (once at start / not same day / tick past midnight does nothing / showWindow-call does), new day clears yesterday's limited stop. Existing stopSourceWork test renamed to pauseStory; IPC validation list updated. `oplog.test.ts`: source-stop and wait entries.
- `npm run typecheck` clean; `npx vitest run`: 92 files, 1550 passed, 1 skipped.

## Concerns
- dailyChecks tests use `vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true })`.
- "slug lạ" for downloadChapters is checked in api.ts by catching `NotFound` (other commands still return `NotFound` for an unknown slug).
- `docs/thiet-ke-he-thong.md` still mentions `DUE_SCAN_MS`/`stopSourceWork` (docs are Task 9).
- `check-error` event still handled in the controller though no longer emitted.
