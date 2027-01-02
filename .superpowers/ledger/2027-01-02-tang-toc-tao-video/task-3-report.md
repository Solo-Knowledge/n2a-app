# Task 3 report

Status: DONE_WITH_CONCERNS. Commit 278c7ba `perf(media): mã hoá tiếng của video ghép song song`.

## What changed
- `concatFileLine` moved from `video.ts` into `audio-parts.ts`; `video.ts` imports it from there, so the two modules no longer import each other.
- `src/core/media/pool.ts`: `runPool` (bounded lanes; the first failure or an outer abort aborts an inner controller; waits for every lane; throws the first error, or `signal.reason` for an outer abort).
- `video.ts`: `encodeParallelism(cpus = availableParallelism())`, and `renderVideo` now works in two steps:
  - Each part gets its own `graph-NNNN.txt` and, only when used, `original-NNNN.list`/`sound-NNNN.list` (from `loopWindow`, with `-ss seekS` before `-f concat` when it is above 0). It opens only the chapters `partChapters` returns and writes `-bsf:a noise=drop=lt(n\,D)+gte(n\,D+K)` to ADTS `part-NNNN.aac`. The parts run in `runPool`.
  - Then the parts are streamed into `audio.aac` (each removed once appended), and one copy run uses the brief's exact args (`-itsoffset -0.021333 -f aac`).
  - Progress is 75% encoding (each part clamped to its length) plus 25% joining, never goes back, and ends with `totalMs`. On failure the output, `audio.aac` and the part files are removed. The output check at the end is unchanged.
- Tests: `pool.test.ts` (4 tests); `render.test.ts` has the join test for voice, 220 Hz 2 s background and original sound, plus the broken-chapter → `FfmpegError` test and the progress test.

## Verified (ffmpeg-static 7.0.2, 4 cores)
- The noise bsf expression with a single `\` works. A single-part render matches the raw PCM mix within 0.018 with no lag, so `-itsoffset -0.021333` is right. `many.length === one.length` holds exactly.
- The join diffs measured are at most 0.0064, well under the 0.02 threshold, which was kept.
- Mutation "lower dropFrames by 1" (only the `lt` term): all three join tests FAIL (0.13 to 0.30). Code restored. If `gte` is lowered too, the stream stays continuous, so that is not a real mutation.
- Mutation "drop `async=1`": the background test does **NOT** fail, and neither do the other two. The results are identical to the sample. On this ffmpeg, normalized m4a loops (2 s, 2.01 s and 2.3 s were tried) already have timestamps that match their samples, so `async` changes nothing here. I tried a non-production background (m4a with no edit list) to force seam drift, but it fails with `async=1` as well, so it shows nothing about `async` and was not kept. The brief's claim could not be shown on ffmpeg 7.0.2; it may hold on 6.1 (Windows), which was not available.

## Concerns
1. See the `async=1` point above: the test does not prove that `async=1` is needed (on this ffmpeg it is not).
2. In the "original" mix, one spot inside a part (13.13 s, about 20 ms, not at a join) differs from the single-part encode by 0.088. The mixed PCM of that part equals the single-run PCM exactly after the pre-roll (diff 0.0002). Re-encoding the same part PCM with plain ffmpeg aac shows the same 0.088, so the difference is the AAC encoder's own behaviour for that start, not a mix or join error. The signal is synthetic (three pure tones). No clicks were found: a second-difference check showed no spikes.
3. Leftover `graph-*`/`*-NNNN.list` files stay in `workDir`; the caller's `.work/video-<job>` cleanup removes them.
4. The output length is 883712 samples, not 883200 (totalMs × 48), because `-t` with `-c copy` cuts on a packet boundary. It is the same for one part and many parts, and within `DURATION_TOLERANCE_S`.

Tests: `npx vitest run src/core/media src/core/library` 32 files, 621 passed, 1 skipped; boundaries pass; `npm run typecheck` clean.
