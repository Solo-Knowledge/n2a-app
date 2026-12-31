import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Only TS tests beside the source. Keeps Vitest out of .worktrees/, dist/ and node_modules/.
    include: ["src/**/*.test.ts"],
    // Network tests run only via `npm run test:network` (vitest.network.config.ts).
    exclude: [...configDefaults.exclude, "**/*.network.test.ts"],
    environment: "node",
    // Point HOME/config dirs at a temp folder so no test touches the developer's real config.
    setupFiles: ["./vitest.setup.ts", "./vitest.offline.ts"],
    // One temp folder per run (TMPDIR/TEMP/TMP), removed when the run ends.
    globalSetup: ["./vitest.global-setup.ts"],
    // Pipeline/ffmpeg tests run real ffmpeg/ffprobe, which can take longer than 5 s on a busy Windows runner.
    testTimeout: 30_000,
  },
});
