# Task 1 report: encodeAudio
- RED: `npx vitest run src/core/media/ffmpeg.test.ts -t encodeAudio` -> 1 failed, "TypeError: encodeAudio is not a function".
- GREEN: same command -> 1 passed. `npm run typecheck` clean; `npx vitest run src/core/media` -> 21 passed.
- Added `encodeAudio` after `encodeVideo` in src/core/media/ffmpeg.ts (encodeVideo kept); test in ffmpeg.test.ts.
