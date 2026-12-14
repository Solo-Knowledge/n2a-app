# Task 2 report
RED: `npx vitest run src/core/media/video.test.ts` failed with "Cannot find module './video'" (no tests ran).
GREEN: `npx vitest run src/core/media` -> 24 passed (8 new). `npm run typecheck` clean; `src/boundaries` 18 passed.
Notes: `run` exported as `runTool(name, path, args, signal?, onStdout?)` (extra optional onStdout so -progress pipe:1 needs no second spawn). Tools resolved with `resolveFfmpeg()` (no getTools in core). makeMedia has an extra optional `video: false` for audio-only files. Test files generated with lavfi in tmp dirs.
