import { expect, test } from "vitest";
import { roundHalfEven } from "./num";

test("roundHalfEven rounds ties to even like Python's round()", () => {
  const cases: [number, number][] = [[0.5, 0], [1.5, 2], [2.5, 2], [12.5, 12], [2.4, 2], [2.6, 3], [-1.5, -2], [-2.5, -2]];
  for (const [x, want] of cases) expect(roundHalfEven(x)).toBe(want);
  expect(Math.abs(roundHalfEven(-0.5))).toBe(0);
});
