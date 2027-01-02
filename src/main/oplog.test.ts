import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

// Lets one test make `n2a.log` impossible to rename, like a file another Windows program holds open.
const held = vi.hoisted(() => ({ on: false }));
vi.mock("node:fs", async (real) => {
  const fs = await real<typeof import("node:fs")>();
  return {
    ...fs,
    renameSync: (from: string, to: string) => {
      if (held.on && String(from).endsWith("n2a.log")) throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
      fs.renameSync(from, to);
    },
  };
});

import { errorFields, eventLogEntry, gateLogEntry, OpLog, proxySecrets } from "./oplog";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "n2a-log-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const text = (name = "n2a.log") => readFileSync(join(dir, "logs", name), "utf8");

test("a limit wait is not logged", () => {
  expect(eventLogEntry({ type: "queue", event: { event: "limit-wait", jobId: 1, chapterId: 2, provider: "edge", until: 5 } })).toBeNull();
});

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
  expect(() => new OpLog(join(dir, "logs")).start({})).not.toThrow();
  expect(() => new OpLog(join(dir, "logs")).quit()).not.toThrow();
});

const events = () => text().trimEnd().split("\n").map((l) => l.split(" ").slice(1, 3).join(" "));
const open = () => new OpLog(join(dir, "logs"), { now: () => new Date("2026-12-28T01:02:03.004Z") });

test("the first run and a run after a clean quit report nothing", () => {
  const a = open(); a.start({}); a.quit();
  open().start({});
  expect(events()).toEqual(["INFO app-start", "INFO app-quit", "INFO app-start"]);
});

test("a run that did not quit is reported by the next one, with its last time and event", () => {
  const a = open(); a.start({}); a.write("info", "command", { name: "x" });
  open().start({});
  expect(events()).toEqual(["INFO app-start", "INFO command", "WARN previous-run-unclean", "INFO app-start"]);
  expect(text()).toContain('previous-run-unclean {"lastTime":"2026-12-28T01:02:03.004Z","lastEvent":"command"}');
});

test("a last line cut by a power loss is reported and does not swallow the next line", () => {
  mkdirSync(join(dir, "logs"));
  writeFileSync(join(dir, "logs", "n2a.log"), "2026-12-28T01:00:00.000Z INFO app-quit {}\n2026-12-2");
  open().start({ version: "1" });
  const lines = text().trimEnd().split("\n");
  expect(lines[1]).toBe("2026-12-2");
  expect(lines[2]).toMatch(/ WARN previous-run-unclean \{\}$/);
  expect(lines[3]).toMatch(/ INFO app-start /);
});

test("nothing is written after quit", () => {
  const a = open(); a.start({}); a.quit(); a.write("info", "late");
  expect(events().at(-1)).toBe("INFO app-quit");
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

test("queue events: ids, results and the story of a video, never a chapter title or a file name", () => {
  expect(eventLogEntry({ type: "queue", event: { event: "chapter-started", jobId: 1, chapterId: 2, title: "Tên bí mật" } })).toEqual(["info", "queue.chapter-started", { jobId: 1, chapterId: 2 }]);
  expect(eventLogEntry({ type: "queue", event: { event: "chapter-done", jobId: 1, chapterId: 2, file: "f.mp3", durationS: 3 } })).toEqual(["info", "queue.chapter-done", { jobId: 1, chapterId: 2, durationS: 3 }]);
  expect(eventLogEntry({ type: "queue", event: { event: "chapter-failed", jobId: 1, chapterId: 2, error: "lỗi" } })).toEqual(["error", "queue.chapter-failed", { jobId: 1, chapterId: 2, error: "lỗi" }]);
  expect(eventLogEntry({ type: "queue", event: { event: "video-started", jobId: 1, story: "Tên" } })).toEqual(["info", "queue.video-started", { jobId: 1, story: "Tên" }]);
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

test("downloads: a source stop and a wait are logged with their status and times", () => {
  expect(
    eventLogEntry({ type: "downloads", event: { type: "source-stop", source: "fake", slug: "a", kind: "limited", message: "m", retryAt: 5, status: 429 } }),
  ).toEqual(["warn", "downloads.source-stop", { slug: "a", source: "fake", kind: "limited", status: 429, retryAt: 5, message: "m" }]);
  expect(eventLogEntry({ type: "downloads", event: { type: "wait", slug: "a", wait: { why: "limit", until: 9 } } })).toEqual([
    "info",
    "downloads.wait",
    { slug: "a", why: "limit", until: 9 },
  ]);
  expect(eventLogEntry({ type: "downloads", event: { type: "wait", slug: "a", wait: { why: "checking" } } })).toEqual([
    "info",
    "downloads.wait",
    { slug: "a", why: "checking", until: null },
  ]);
});

test("start adds the missing newline after a clean quit line cut before its newline", () => {
  mkdirSync(join(dir, "logs"));
  writeFileSync(join(dir, "logs", "n2a.log"), "2026-12-28T01:02:03.004Z INFO app-quit {}");
  const log = new OpLog(join(dir, "logs"));
  log.start({});
  const lines = text().split("\n");
  expect(lines[0]).toMatch(/ app-quit \{\}$/);
  expect(lines[1]).toMatch(/ INFO app-start /);
  expect(text()).not.toContain("previous-run-unclean");
});

test("a log file held by another program loses no new line and no older file, and rotates once it is free", () => {
  const log = new OpLog(join(dir, "logs"), { maxBytes: 200, maxFiles: 3 });
  const pad = "x".repeat(60);
  for (let i = 0; i < 5; i++) log.write("info", `before-${i}`, { pad });
  const all = () => readdirSync(join(dir, "logs")).map((f) => text(f)).join("");
  const kept = [...all().matchAll(/before-\d/g)].map((m) => m[0]);
  held.on = true;
  try {
    for (let i = 0; i < 6; i++) log.write("info", `held-${i}`, { pad });
  } finally {
    held.on = false;
  }
  for (let i = 0; i < 6; i++) expect(text()).toContain(`held-${i}`);
  // One older file may leave to make room, never more, however often the rotation is tried again.
  expect([...all().matchAll(/before-\d/g)].length).toBeGreaterThanOrEqual(kept.length - 1);
  log.write("info", "after", { pad });
  expect(text()).toContain("after");
  expect(text()).not.toContain("held-5");
});

test("source gate: an IP fault and a switch of IP, with no password; a plain change is not logged", () => {
  expect(gateLogEntry({ type: "ip-fault", fault: { ip: "home", host: "truyenhh.com", source: "truyenhh-com", kind: "limited", at: 1, until: 600_001 } })).toEqual([
    "warn", "source.ip-fault", { source: "truyenhh-com", host: "truyenhh.com", ip: "home", kind: "limited", until: 600_001 },
  ]);
  expect(gateLogEntry({ type: "switched", source: "truyenhh-com", from: "1.2.3.4", to: "5.6.7.8", kind: "refused" })).toEqual([
    "info", "source.switched", { source: "truyenhh-com", from: "1.2.3.4", to: "5.6.7.8", kind: "refused" },
  ]);
  expect(gateLogEntry({ type: "changed" })).toBeNull();
  // the controller logs the gate event itself: the app events it sends are not logged again
  expect(eventLogEntry({ type: "source-ip", source: "s", name: "S", from: "a", to: "b", kind: "limited" })).toBeNull();
  expect(eventLogEntry({ type: "sources-changed" })).toBeNull();
});

test("proxy passwords from proxies.txt are hidden, a {session} password by its fixed parts; no file, no secret", () => {
  expect(proxySecrets(join(dir, "none"))).toEqual([]);
  writeFileSync(join(dir, "proxies.txt"), "http://u:s3cret-pw@1.2.3.4:8000\nhttp://g-{session}:fixd-{session}-tail@gate.test:7000\n1.2.3.5:80\n");
  expect(proxySecrets(dir)).toEqual(["s3cret-pw", "fixd-", "-tail"]);
  const log = new OpLog(join(dir, "logs"), { secrets: () => proxySecrets(dir) });
  log.write("warn", "x", { message: "lỗi s3cret-pw và fixd-ab12cd34-tail", ip: "http://u@1.2.3.4:8000" });
  expect(text()).not.toMatch(/s3cret-pw|fixd-|-tail|u@/);
});

test("a proxy password under 4 characters is hidden too, but only as a word of its own", () => {
  writeFileSync(join(dir, "proxies.txt"), "http://u:ab@1.2.3.4:8000\nhttp://u:x+@1.2.3.5:8000\nhttp://u:-/@1.2.3.6:8000\n");
  const log = new OpLog(join(dir, "logs"), { secrets: () => proxySecrets(dir) });
  log.write("warn", "x", { message: "đăng nhập u:ab lỗi, mật khẩu 'ab', x+ và u:ab", dash: "u:-/ lỗi", other: "tab abc cab về" });
  expect(text()).toContain("đăng nhập u:*** lỗi, mật khẩu '***', *** và u:***");
  expect(text()).toContain("u:*** lỗi\"");
  expect(text()).toContain("tab abc cab về");
});
