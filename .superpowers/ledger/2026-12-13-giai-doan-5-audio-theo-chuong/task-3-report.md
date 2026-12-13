# Task 3 report: chapter audio replaces video

Status: DONE_WITH_CONCERNS
Commit: 4c8f6a2 `feat: mỗi chương ra .mp3 + .srt (audio_* thay video_*), bỏ lý do lệch nền`

## TDD

New or changed tests, written first:
- `src/core/pipeline.test.ts`: the end-to-end convert now writes `out.mp3`. It checks with ffprobe that the streams are `["mp3"]`, that `result.output`/`result.subtitles` are `out.mp3`/`out.srt`, and that the `.srt` contains cues. New `test.each([2,3,4,5])` "a publish failure at step %i leaves no .part.mp3 or .part.srt". `partMp4Path` is replaced by `partMainPath`.
- `src/core/library/library.test.ts` adds a new `describe("chapter audio")` with three tests:
  - `a rendered chapter is co-audio with out/00001 - <title>.mp3 and .srt`: lists the out/ files, checks `audioFile` and `durationS > 0`, and checks that `chapter-done.file` ends in `.mp3`.
  - `changing voice or rate gives lech giong-toc-do, editing text gives noi-dung, and there is no nen reason`: changing the background marks nothing.
  - `a leftover .tmp-<id>.mp3 is put back on the next sync` (Review Focus 2).
- `src/core/library/jobs.test.ts`: `createJob missing picks chua-co-audio and mat-file (.mp3 deleted)`.

RED (`npx vitest run src/core` before implementing): **31 failed**. These include the 3 new library tests, the jobs test, pipeline "end to end with the fake provider", "a stale out.part.mp3 is overwritten", "a merge failure leaves no output" and "abort at merge time leaves no output", plus every test renamed to `.mp3`/`co-audio`/`audio_file`. The new publish-step tests passed in RED, so they proved nothing there: the old pipeline wrote `.part.mp4`, so no `.part.mp3` could be left over. They only guard the new code.

GREEN: `npm run typecheck` is clean. `npx vitest run` (full suite): **51 files, 677 tests passed**.

## Implementation
- `store.ts` MIGRATIONS[0]: `audio_file, audio_text_hash, audio_provider, audio_voice, audio_rate, audio_duration, audio_at`. `video_bg_hash` is gone. `bg_*` on stories stays (Task 4).
- `output-files.ts`: `partMainPath` = `<stem>.part<ext of output>`. The 5-step order of `publishPair` is unchanged.
- `pipeline.ts`: `image` option removed; calls `encodeAudio`. The duration still comes from the PCM `totalMs`.
- `ffmpeg.ts`: removed `encodeVideo`, `VIDEO_WIDTH/HEIGHT`, `BACKGROUND`, `MAX_GIF_FPS`. Kept `probeImage`, `ImageInfo`, `isWebp`, `webpToPng`.
- `worker.ts`: no bgPath/probeImage. Temp files are `audio.mp3`/`audio.srt`. Publish writes `out/<name>.mp3` and `audio_*`. `chapter-done.file` is `<name>.mp3`.
- `library.ts`:
  - New state and reason types. `reasonsFor` has no `nen` and no `?? "edge"`.
  - Every `video_file` is now `audio_file`, and `.mp4` is now `.mp3` (chapterStatus, syncNames/renamePendingOf, removeOutFiles, pending_deletes regex `(mp3|srt)`, createJob missing).
  - Renames: `withAudio`, `deletedAudio(s)`, `hasAudio`.
  - `previewStory` ignores `background` now (the param stays until Task 4).
- Voice-cache names (`ChapterStatus.audio`, `audioExpiresAt`, `AudioState`, `audioOf`, `onAudioReady`) are left as they are for Task 5.
- Renderer:
  - `view.ts`: `co-audio`, `REASON` without `nen`, `cardFacts` reads `withAudio`.
  - StoryScreen/StoryDialog/LibraryScreen: `audioFile`, `audioCount`, `withAudio`.
  - UI labels ("Có video", …) and `videoBadge` are left for Task 5.
- Tests renamed mechanically in ai, data-safety, jobs, library, controller, tray-model, view, ffmpeg (the encoder list is now `["libmp3lame","aac"]`; the `encodeVideo` tests are removed; the paths-with-spaces test uses `encodeAudio`) and pipeline.subtitles.
- Removed test: "a video with no recorded provider counts as Edge" (the `?? "edge"` fallback is gone). The old "voice, defaults, thumbnail and background changes" test now expects a background change to leave chapters `co-audio`.

## Choices outside the strict brief
1. **Review Focus 2 / syncNames.** Before, step 0 (putting back `.tmp-<id>.*`) only looked at chapters with `rename_pending = 1`. After a plain render with no name change, a leftover `.tmp-<id>.mp3` was never restored, so the required test could not pass. Step 0 now covers every chapter with `audio_file`. To keep it cheap, `renamePendingOf` reads `out/` once, collects the `.tmp-*` names, and returns early when nothing is pending and there are no leftovers.
2. **Scripts.** The column rename and the new state name would break smoke and e2e, so I changed `scripts/smoke.mjs` and the e2e scripts (`co-video` → `co-audio`; `cache.mjs` SQL → `audio_file`).
   - In `scripts/e2e/app.mjs`, the cover-change check used to click a "Xác nhận" popup and expect reason `nen`. Changing the cover now marks nothing out of date, so that popup no longer appears. The check now asserts that no chapter is lech.
   - None of these e2e scripts were run (they need Electron and a display).

## Concerns
- The e2e/smoke edits above are untested in this task. Task 8 runs `npm run check` and e2e.
- `scripts/e2e/flows/story-dialog.mjs` still looks for the "Nền video" UI, which is Task 4's job. Its `!reasons.includes("nen")` assertion still holds.
- Until Task 5, the UI labels still say "video" ("Có video", "Mở thư mục video", "Convert chương chưa có video").
