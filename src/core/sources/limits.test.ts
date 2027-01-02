import { expect, test } from "vitest";
import { DEFAULT_LIMIT, LIMIT_MAX, nextCallAt, type SourceLimit } from "./limits";

const L = (p: Partial<SourceLimit>): SourceLimit => ({ perSecond: null, perMinute: null, perHour: null, ...p });

test("defaults: 5 per second, nothing else", () => {
  expect(DEFAULT_LIMIT).toEqual({ perSecond: 5, perMinute: null, perHour: null });
  expect(LIMIT_MAX).toEqual({ perSecond: 100, perMinute: 6000, perHour: 360000 });
});

test("perSecond spaces calls from the last one", () => {
  expect(nextCallAt(DEFAULT_LIMIT, [1000], 1050)).toBe(1200);
  expect(nextCallAt(DEFAULT_LIMIT, [], 1050)).toBeLessThanOrEqual(1050);
  expect(nextCallAt(L({ perSecond: 3 }), [0], 0)).toBe(334);
});

test("perMinute and perHour use a sliding window", () => {
  const m = L({ perMinute: 2 });
  expect(nextCallAt(m, [0, 10_000], 20_000)).toBe(60_000);
  expect(nextCallAt(m, [0, 10_000], 60_000)).toBeLessThanOrEqual(60_000);
  const h = L({ perHour: 2 });
  expect(nextCallAt(h, [0, 10_000], 20_000)).toBe(3_600_000);
  expect(nextCallAt(h, [0, 10_000], 3_600_000)).toBeLessThanOrEqual(3_600_000);
});

test("the latest of the three wins", () => {
  const l = L({ perSecond: 1, perMinute: 2, perHour: 2 });
  expect(nextCallAt(l, [0, 10_000], 20_000)).toBe(3_600_000);
});

test("retry ignores minute and hour but keeps the second", () => {
  const l = L({ perSecond: 5, perMinute: 1, perHour: 1 });
  expect(nextCallAt(l, [1000], 1050, true)).toBe(1200);
});

test("all null: always allowed", () => {
  expect(nextCallAt(L({}), [1, 2, 3], 4)).toBeLessThanOrEqual(4);
});

test("calls after now are ignored", () => {
  expect(nextCallAt(L({ perHour: 1, perSecond: 1 }), [10 + 7_200_000], 10)).toBeLessThanOrEqual(10);
});
