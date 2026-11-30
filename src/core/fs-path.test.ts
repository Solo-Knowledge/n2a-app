import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";

let dir: string | undefined;

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

test("writes and reads back a file whose name has spaces and Vietnamese letters", () => {
  dir = mkdtempSync(join(tmpdir(), "n2a-"));
  const name = "chương một – thử.txt";
  writeFileSync(join(dir, name), "Xin chào", "utf8");

  expect(readdirSync(dir).map((n) => n.normalize("NFC"))).toContain(name);
  expect(readFileSync(join(dir, name), "utf8")).toBe("Xin chào");
});
