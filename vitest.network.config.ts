import { defineConfig } from "vitest/config";

// Tests that call the real edge-tts service. Run with `npm run test:network`; not part of `npm run check`.
export default defineConfig({
  test: {
    include: ["src/**/*.network.test.ts", "spike/**/*.network.test.ts"],
    environment: "node",
    testTimeout: 120_000,
  },
});
