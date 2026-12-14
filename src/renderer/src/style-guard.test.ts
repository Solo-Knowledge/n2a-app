import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const dir = import.meta.dirname;
const css = readFileSync(join(dir, "styles.css"), "utf8");
const html = readFileSync(join(dir, "..", "index.html"), "utf8");

test("styles.css không tải gì từ mạng và chỉ có giao diện tối", () => {
  expect(css).not.toMatch(/https?:\/\//);
  expect(css).not.toMatch(/@import\s+url/);
  expect(css).not.toMatch(/prefers-color-scheme/);
  expect(css).toMatch(/color-scheme:\s*dark/);
});

const tsxFiles = readdirSync(dir)
  .filter((f) => f.endsWith(".tsx"))
  .map((f) => [f, readFileSync(join(dir, f), "utf8")] as const);

test("renderer không dùng emoji hay ký tự giả icon", () => {
  for (const [file, src] of tsxFiles) expect(src, file).not.toMatch(/[←≡🗑⚠✓✗⟳✕▶⏸●]|\p{Extended_Pictographic}/u);
});

test("CSP của renderer giữ nguyên", () => {
  expect(html).toContain(`content="default-src 'self'; script-src 'self'; img-src 'self' data:; media-src 'self' n2a-audio:"`);
});
