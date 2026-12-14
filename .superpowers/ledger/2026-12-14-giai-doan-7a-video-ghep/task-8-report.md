# Task 8 report: job video trong hàng chờ

Commit: 43d82ab `feat(library): job video trong hàng chờ`

## Changes
- `src/core/library/video.ts`: `runVideoJob(lib, jobId, { tools, signal, owns, emit })` following spec 4.4 steps 1-8:
  1. recheck (story, every chapter_id exists / has text / `co-audio` / .srt on disk; every mix asset exists, san-sang, file on disk). Problems are joined into one sentence, e.g. "Chương 2 không còn audio khớp; 1 chương đã bị xoá." (a deleted chapter has no position any more, so it is counted).
  2. copies mp3/srt to `.work/video-<id>/c0001.mp3|srt`...; 3. `chapterSpans` + `ffmetadata` + `concatSrt` → `out.part.srt`, `total_ms` updated; 4-6. `renderVideo` (progress event every ffmpeg tick, `progress_ms` written at most once per second); 7. `owns()` + `throwIfAborted`, `videoFileName`, renames `out.part.*` → `video/<name>.part.*` → `video/<name>.*`, then one tx guarded by `owns()`, story still there and job still `dang-chay` (insert `videos`, `video_jobs.video_id`, `jobs.status='xong'`); otherwise published files are removed; 8. `.work/video-<id>` removed in `finally`.
  - Failure → `xong-co-loi` + `video_jobs.error` + `video-failed`. Abort → rethrows `signal.reason`.
  - Story deleted (before start, during render, or at publish) → `endVideoJobStoryDeleted`: `jobs.status='xong'`, `video_jobs.error = STORY_DELETED_NOTE` ("truyện đã bị xoá"), nothing published.
  - Exports `STORY_DELETED_NOTE`, `endVideoJobStoryDeleted`, `videoWorkDir`.
- `src/core/library/worker.ts`: `QueueEvent` + `video-started {jobId, story(name)}`, `video-progress {jobId, doneMs, totalMs}`, `video-done {jobId, file}`, `video-failed {jobId, error}`. The `setInterval` logic is now `watch(jobId, itemId | null, halt)` returning `{ check, stop }`; for video jobs it halts on `da-huy` (cancel) and `video_jobs.story_id IS NULL` (deleted). New branch `job.kind === 'video'` placed before the job_items lookup → `runVideo` maps stops: pause → `tam-dung` (progress reset), interrupt → `requeueHead`, cancel → nothing (already da-huy), deleted → xong + note, lost → lostLock. The `owns` passed to `runVideoJob` runs one `watch.check()` first so a pause/cancel issued just before publishing is never missed (makes the tests deterministic). Video jobs don't emit `job-started` (they emit `video-started`) but do emit `job-done`. RunSummary `done/failed` still count chapters only.
- `src/core/library/library.ts`: `cacheInUse()` includes `video-<id>` for video jobs `dang-chay`, so `sweepWork`/`cleanCache` remove `.work/video-*` of any other job (non-numeric names were already treated as expired). **Bug fix found on the way:** `deleteStory` and the `addChapter` rollback deleted every unfinished job with no job_items — i.e. every waiting video job of every story; now restricted to `kind != 'video'`.
- `src/core/library/index.ts`: exports `runVideoJob`, `STORY_DELETED_NOTE` (QueueEvent lives in worker.ts and was already re-exported).

## Tests
`src/core/library/video-job.test.ts` (10 tests, real ffmpeg, fake provider via `run()`, assets via `makeMedia` + `runAssetPrep`): the 9 from the brief + "deleting a story keeps the video jobs of other stories". Stable over 3 runs (~30 s).
`npm run typecheck` clean; `npx vitest run src/core src/main`: 62 files, 876 passed, 1 skipped; `src/boundaries` 18 passed.

## Concerns
- The "truyện đã bị xoá" note is stored in `video_jobs.error` with status `xong` (jobs has no note column, schema fixed). Task 9 UI must show error on a `xong` job as a note, not "Lỗi".
- Spec step 1 says a missing story is an error; I treat a story deleted before the job starts the same as during the run (`xong` + note), since deleting a story is the user's choice.
- Pause/cancel/interrupt are triggered on `video-started` (before the ffmpeg run starts); with pollMs 10 and ~2 min of fake voice they usually land during ffmpeg, and the pre-publish `check()` makes the outcome deterministic either way.
- `video-progress` is emitted on every ffmpeg progress line (~2/s), not throttled.
