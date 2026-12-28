import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { errorFields, eventLogEntry, OpLog } from "./oplog";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "n2a-log-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const text = (name = "n2a.log") => readFileSync(join(dir, "logs", name), "utf8");

test("writes one line per entry: time, level, event, fields", () => {
  const log = new OpLog(join(dir, "logs"), { now: () => new Date("2026-12-28T01:02:03.004Z") });
  log.write("info", "app-start", { version: "1.2.3" });
  log.write("error", "x", { stack: "a\nb" });
  expect(text()).toBe('2026-12-28T01:02:03.004Z INFO app-start {"version":"1.2.3"}\n2026-12-28T01:02:03.004Z ERROR x {"stack":"a\\nb"}\n');
});

test("appends to the file of an earlier run", () => {
  new OpLog(join(dir, "logs")).write("info", "first");
  new OpLog(join(dir, "logs")).write("info", "second");
  expect(text().split("\n").map((l) => l.split(" ")[2])).toEqual(["first", "second", undefined]);
});

test("rotates by size and keeps a bounded number of files", () => {
  const log = new OpLog(join(dir, "logs"), { maxBytes: 200, maxFiles: 3 });
  for (let i = 0; i < 50; i++) log.write("info", `event-${i}`, { pad: "x".repeat(60) });
  expect(readdirSync(join(dir, "logs")).sort()).toEqual(["n2a.1.log", "n2a.2.log", "n2a.log"]);
  expect(text()).toContain("event-49");
  for (const f of readdirSync(join(dir, "logs"))) expect(text(f).length).toBeLessThanOrEqual(200);
});

test("hides saved keys, URL logins and the home folder, also inside nested text", () => {
  const log = new OpLog(join(dir, "logs"), { secrets: () => ["super-secret-key"] });
  log.write("error", "e", { message: "gateway said super-secret-key at http://u:pw@h/v1", stack: `at ${join(homedir(), "app", "x.js")}:1` });
  expect(text()).not.toContain("super-secret-key");
  expect(text()).not.toContain("u:pw");
  expect(text()).not.toContain(JSON.stringify(homedir()).slice(1, -1));
  expect(text()).toContain("~");
});

test("cuts a very long text", () => {
  new OpLog(join(dir, "logs")).write("error", "e", { message: "y".repeat(100_000) });
  expect(text().length).toBeLessThan(5_000);
});

test("a folder that cannot be written never throws", () => {
  writeFileSync(join(dir, "logs"), "a file, not a folder");
  expect(() => new OpLog(join(dir, "logs")).write("info", "x")).not.toThrow();
});

test("ensureDir creates the folder so it can be opened before the first line", () => {
  const log = new OpLog(join(dir, "logs"));
  log.ensureDir();
  expect(existsSync(join(dir, "logs"))).toBe(true);
});

test("errorFields keeps the name, message, stack and cause", () => {
  const f = errorFields(new TypeError("hỏng", { cause: new Error("gốc") }));
  expect(f).toMatchObject({ error: "TypeError", message: "hỏng", cause: "gốc" });
  expect(f.stack).toContain("oplog.test.ts");
  expect(errorFields("chuỗi")).toEqual({ message: "chuỗi" });
});

test("queue events: ids and results only, never a title, story or file name", () => {
  expect(eventLogEntry({ type: "queue", event: { event: "chapter-started", jobId: 1, chapterId: 2, title: "Tên bí mật" } })).toEqual(["info", "queue.chapter-started", { jobId: 1, chapterId: 2 }]);
  expect(eventLogEntry({ type: "queue", event: { event: "chapter-done", jobId: 1, chapterId: 2, file: "f.mp3", durationS: 3 } })).toEqual(["info", "queue.chapter-done", { jobId: 1, chapterId: 2, durationS: 3 }]);
  expect(eventLogEntry({ type: "queue", event: { event: "chapter-failed", jobId: 1, chapterId: 2, error: "lỗi" } })).toEqual(["error", "queue.chapter-failed", { jobId: 1, chapterId: 2, error: "lỗi" }]);
  expect(eventLogEntry({ type: "queue", event: { event: "video-started", jobId: 1, story: "Tên" } })).toEqual(["info", "queue.video-started", { jobId: 1 }]);
  expect(eventLogEntry({ type: "queue", event: { event: "queue-paused", reason: "edge" } })).toEqual(["warn", "queue.queue-paused", { reason: "edge" }]);
});

test("progress ticks and refresh signals are not logged", () => {
  expect(eventLogEntry({ type: "changed" })).toBeNull();
  expect(eventLogEntry({ type: "queue", event: { event: "progress", jobId: 1, chapterId: 2, done: 1, total: 3 } })).toBeNull();
  expect(eventLogEntry({ type: "queue", event: { event: "video-progress", jobId: 1, doneMs: 1, totalMs: 3 } })).toBeNull();
  expect(eventLogEntry({ type: "assets", event: { event: "asset-progress", id: 1, progress: 0.5 } })).toBeNull();
  expect(eventLogEntry({ type: "downloads", event: { type: "idle" } })).toBeNull();
  expect(eventLogEntry({ type: "downloads", event: { type: "toc-page", slug: "a", page: 1, pages: 2 } })).toBeNull();
  expect(eventLogEntry({ type: "downloads", event: { type: "chapter-done", slug: "a", chapterId: 1, result: "ok" } })).toBeNull();
});

test("downloads and assets: failures carry the reason", () => {
  expect(eventLogEntry({ type: "downloads", event: { type: "story-error", slug: "a", message: "m" } })).toEqual(["error", "downloads.story-error", { slug: "a", message: "m" }]);
  expect(eventLogEntry({ type: "downloads", event: { type: "chapter-done", slug: "a", chapterId: 1, result: "loi-tai" } })).toEqual(["warn", "downloads.chapter-done", { slug: "a", chapterId: 1, result: "loi-tai" }]);
  expect(eventLogEntry({ type: "assets", event: { event: "asset-failed", id: 1, error: "e" } })).toEqual(["error", "assets.asset-failed", { id: 1, error: "e" }]);
});
