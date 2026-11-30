import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Only TS tests beside the source. Keeps Vitest out of .worktrees/, dist/ and node_modules/.
    include: ["src/**/*.test.ts"],
    // Network tests run only via `npm run test:network` (vitest.network.config.ts).
    exclude: [...configDefaults.exclude, "**/*.network.test.ts"],
    environment: "node",
    // Pipeline/ffmpeg tests run real ffmpeg/ffprobe, which can take longer than 5 s on a busy Windows runner.
    testTimeout: 30_000,
  },
});
