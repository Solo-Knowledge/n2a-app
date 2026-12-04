import { tmpdir } from "node:os";
import { expect, test } from "vitest";

// vitest.global-setup.ts gives every run its own temp folder, deleted at the end.
test("os.tmpdir() points into the run's own temp folder", () => {
  expect(tmpdir()).toContain("n2a-vitest-");
});
