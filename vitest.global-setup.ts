// Runs once per vitest run, in the main process, before any worker starts. Gives the whole run its own temp folder
// (TMPDIR/TEMP/TMP) and deletes it at the end, so tests that forget to clean up leave nothing behind (review 2026-12-04, TU-07).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const KEYS = ["TMPDIR", "TEMP", "TMP"] as const;

export default function setup(): () => void {
  const dir = mkdtempSync(join(tmpdir(), "n2a-vitest-"));
  const before = KEYS.map((k) => [k, process.env[k]] as const);
  for (const k of KEYS) process.env[k] = dir;
  return () => {
    for (const [k, v] of before) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // a leftover temp folder must not fail the run
    }
  };
}
