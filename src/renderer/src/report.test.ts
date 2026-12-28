import { expect, test } from "vitest";
import { errorReport, isNoise } from "./report";

test("an Error keeps its name, message and stack", () => {
  const e = new TypeError("hỏng");
  expect(errorReport("render", e, "\n at App")).toEqual({ kind: "render", error: "TypeError", message: "hỏng", stack: e.stack, componentStack: "\n at App" });
});
test("anything can be thrown: the message is always readable text", () => {
  expect(errorReport("error", "chuỗi")).toEqual({ kind: "error", message: "chuỗi" });
  expect(errorReport("rejection", undefined)).toEqual({ kind: "rejection", message: "undefined" });
  expect(errorReport("error", { a: 1 })).toEqual({ kind: "error", message: '{"a":1}' });
  const loop: any = {};
  loop.self = loop;
  expect(errorReport("error", loop).message).toBe("[object Object]");
  expect(errorReport("error", new Error("")).message).toBe("(không có thông báo)");
});
test("the ResizeObserver notice is noise, a real error is not", () => {
  expect(isNoise("ResizeObserver loop completed with undelivered notifications.")).toBe(true);
  expect(isNoise("ResizeObserver loop limit exceeded")).toBe(true);
  expect(isNoise("ResizeObserver is not defined")).toBe(false);
});

test("errorReport coerces an Error whose fields are not strings", () => {
  const e = new Error("x");
  Object.defineProperty(e, "message", { value: { a: 1 } });
  Object.defineProperty(e, "name", { value: 42 });
  const r = errorReport("error", e);
  expect(r.message).toBe('{"a":1}');
  expect(r.error).toBe("42");
});
