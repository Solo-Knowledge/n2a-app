import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { InputError, loadText } from "./loader";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "n2a-loader-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("strips the BOM", async () => {
  const p = join(dir, "a.txt");
  writeFileSync(p, Buffer.from([0xef, 0xbb, 0xbf, ...Buffer.from("Xin chào")]));
  expect(await loadText(p)).toBe("Xin chào");
});

test("rejects UTF-16", async () => {
  const p = join(dir, "a.txt");
  writeFileSync(p, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("Tiếng Việt", "utf16le")]));
  await expect(loadText(p)).rejects.toThrow(InputError);
  await expect(loadText(p)).rejects.toThrow(/UTF-8/);
});

test("rejects cp1258 bytes", async () => {
  const p = join(dir, "a.txt");
  writeFileSync(p, Buffer.from([0x56, 0x69, 0xea, 0xf2, 0x74, 0x20, 0x4e, 0x61, 0x6d]));
  await expect(loadText(p)).rejects.toThrow(InputError);
});

test("missing file", async () => {
  await expect(loadText(join(dir, "khong-co.txt"), "khong-co.txt")).rejects.toThrow("Không tìm thấy file: khong-co.txt");
});

test("a directory is an input error", async () => {
  await expect(loadText(dir)).rejects.toThrow(InputError);
});
