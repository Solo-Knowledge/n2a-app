# Task 2 report
- RED: render.test.ts 4 failed ("renderMixPreview is not a function"); video-job.test.ts previewMix 6 failed ("previewMix is not a function").
- GREEN: `vitest run src/core/library src/core/media src/boundaries` = 28 files, 453 passed, 1 skipped. `tsc --noEmit` clean.
- Files: src/core/media/video.ts (PREVIEW_S, renderMixPreview), src/core/library/video.ts (previewMix, checkMix = checkVolume + checkAssets; createVideoJob calls the two parts at its old positions so error order is unchanged), src/core/library/index.ts, both test files.
- Concerns: (1) a chapter whose mp3 was deleted is "mat-file", so classify puts it in needAudio and preview takes the next ready chapter (test added); the ENOENT -> "Không tìm thấy file audio của chương N." branch only covers a race and has no test. (2) When original = 0 (or no video), source videos are not read at all (anullsrc input 0).
