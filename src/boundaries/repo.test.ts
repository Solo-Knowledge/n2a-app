import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { findViolations, listSourceFiles } from "./scan";

test("src/ respects the module boundaries", () => {
  const srcRoot = fileURLToPath(new URL("..", import.meta.url));
  // Skip the scanner's own folder: its unit tests hold forbidden imports as sample strings.
  const self = dirname(fileURLToPath(import.meta.url));
  const files = listSourceFiles(srcRoot)
    .filter((absPath) => dirname(absPath) !== self)
    .map((absPath) => ({ absPath, source: readFileSync(absPath, "utf8") }));
  expect(files.length).toBeGreaterThan(0);
  expect(findViolations(srcRoot, files)).toEqual([]);
});
