import { afterEach, expect, test, vi } from "vitest";
import { withTimeout } from "./timeout";

afterEach(() => vi.useRealTimers());

test("a promise that finishes in time gives its value and leaves no timer", async () => {
  vi.useFakeTimers();
  expect(await withTimeout(Promise.resolve(7), 1000)).toBe(7);
  expect(vi.getTimerCount()).toBe(0);
});

test("a promise that never finishes gives timeout", async () => {
  vi.useFakeTimers();
  const r = withTimeout(new Promise<never>(() => {}), 1000);
  await vi.advanceTimersByTimeAsync(1000);
  expect(await r).toBe("timeout");
});

test("a promise that rejects in time rejects with the same error and leaves no timer", async () => {
  vi.useFakeTimers();
  const err = new Error("boom");
  await expect(withTimeout(Promise.reject(err), 1000)).rejects.toBe(err);
  expect(vi.getTimerCount()).toBe(0);
});
