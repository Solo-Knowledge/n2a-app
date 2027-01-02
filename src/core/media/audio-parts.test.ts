import { expect, test } from "vitest";
import { loopWindow, partChapters, planParts } from "./audio-parts.js";

test("planParts: short total is one part with nothing dropped", () => {
  expect(planParts(5_000)).toEqual([{ startMs: 0, endMs: 5_000, fromMs: 0, toMs: 5_000, dropFrames: 0, keepFrames: null }]);
});
test("planParts: pre-roll is dropped, post-roll is cut by keepFrames", () => {
  expect(planParts(1_500_000)).toEqual([
    { startMs: 0, endMs: 600_000, fromMs: 0, toMs: 600_128, dropFrames: 0, keepFrames: 28_125 },
    { startMs: 600_000, endMs: 1_200_000, fromMs: 598_976, toMs: 1_200_128, dropFrames: 48, keepFrames: 28_125 },
    { startMs: 1_200_000, endMs: 1_500_000, fromMs: 1_198_976, toMs: 1_500_000, dropFrames: 48, keepFrames: null },
  ]);
});
test("planParts: a rest under 1 s joins the previous part", () => {
  const p = planParts(1_200_500);
  expect(p).toHaveLength(2);
  expect(p[1]).toMatchObject({ endMs: 1_200_500, keepFrames: null });
});
test("planParts rejects a part length that is not a multiple of 64 ms", () => {
  expect(() => planParts(10_000, 1_000)).toThrow();
});
test("partChapters", () => {
  const len = [10_000, 10_000, 30_000];
  expect(partChapters(len, 0, 10_000)).toEqual({ first: 0, count: 1, offsetMs: 0 });
  expect(partChapters(len, 10_000, 20_001)).toEqual({ first: 1, count: 2, offsetMs: 0 });
  expect(partChapters(len, 25_000, 40_000)).toEqual({ first: 2, count: 1, offsetMs: 5_000 });
});
test("loopWindow", () => {
  const items = [{ path: "a", durationS: 4 }, { path: "b", durationS: 6 }];
  const w = loopWindow(items, 25_000, 32_000);
  expect(w.seekS).toBeCloseTo(1, 6);
  expect(w.list.split("\n").filter((l) => l.startsWith("file"))).toEqual(["file 'b'", "file 'a'"]);
});
