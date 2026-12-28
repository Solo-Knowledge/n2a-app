import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { InputError } from "../core/library/index";
import type { LogFields, LogLevel } from "./oplog";
import { UiLog } from "./ui-log";

let out: [LogLevel, string, LogFields][];
let ui: UiLog;

beforeEach(() => {
  vi.useFakeTimers();
  out = [];
  ui = new UiLog((l, e, f) => out.push([l, e, f]));
});
afterEach(() => vi.useRealTimers());

describe("UiLog", () => {
  test("a screen is logged with its known fields only", () => {
    ui.screen({ name: "story", slug: "kiem-lai", text: "x" });
    expect(out).toEqual([["info", "screen", { name: "story", slug: "kiem-lai" }]]);
  });
  test("an error carries the screen it happened on", () => {
    ui.screen({ name: "jobs", job: 3 });
    ui.error({ kind: "render", error: "TypeError", message: "m", stack: "s", componentStack: "c", extra: 1 });
    expect(out[1]).toEqual(["error", "ui-error", { screen: "jobs", job: 3, kind: "render", error: "TypeError", message: "m", stack: "s", componentStack: "c" }]);
  });
  test("an error before any screen is logged too", () => {
    ui.error({ kind: "error", message: "m" });
    expect(out).toEqual([["error", "ui-error", { kind: "error", message: "m" }]]);
  });
  test("malformed reports are refused and write nothing", () => {
    for (const v of [null, 1, {}, { name: "khac" }, { name: "story", slug: 5 }, { name: "jobs", job: "1" }]) expect(() => ui.screen(v)).toThrow(InputError);
    for (const v of [null, {}, { kind: "khac", message: "m" }, { kind: "error" }, { kind: "error", message: "m", stack: 1 }]) expect(() => ui.error(v)).toThrow(InputError);
    expect(out).toEqual([]);
  });
  test("20 errors a minute; the rest are counted once the minute ends, even if no error follows", () => {
    for (let i = 0; i < 50; i++) ui.error({ kind: "error", message: `${i}` });
    expect(out).toHaveLength(20);
    vi.advanceTimersByTime(60_000);
    expect(out[20]).toEqual(["warn", "ui-error-suppressed", { count: 30 }]);
    ui.error({ kind: "error", message: "again" });
    expect(out).toHaveLength(22);
  });
  test("flush writes the pending count at once, and only once", () => {
    for (let i = 0; i < 21; i++) ui.error({ kind: "error", message: "m" });
    ui.flush();
    ui.flush();
    vi.advanceTimersByTime(60_000);
    expect(out.filter((l) => l[1] === "ui-error-suppressed")).toEqual([["warn", "ui-error-suppressed", { count: 1 }]]);
  });
});
