import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Only TS tests beside the source. Keeps Vitest out of .worktrees/, dist/, node_modules/ and Python's tests/.
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
