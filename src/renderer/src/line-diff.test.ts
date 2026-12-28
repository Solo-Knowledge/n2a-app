import { expect, test } from "vitest";
import { lineDiff, rightNumbers } from "./line-diff";

const apply = (a: string, b: string) => {
  let out = "", at = 0;
  for (const c of lineDiff(a, b)) (out += a.slice(at, c.fromA) + b.slice(c.fromB, c.toB), (at = c.toA));
  return out + a.slice(at);
};
const removed = (a: string, b: string) => lineDiff(a, b).map((c) => a.slice(c.fromA, c.toA)).filter(Boolean);

test("applying the diff to the left gives the right", () => {
  const texts = ["", "a", "a\n", "a\n\nb", "a\n\nb\n\nc", "x\n\nb", "a: b\n\nc", "a:\n\nb\n\nc", "\n\n", "c\n\nb\n\na\n"];
  for (const a of texts) for (const b of texts) expect(apply(a, b), JSON.stringify([a, b])).toBe(b);
});

test("a joined line shows the text that moved up as removed below", () => {
  expect(removed("Hắn nói:\n\n“Đi.”\n\nHết.", "Hắn nói: “Đi.”\n\nHết.").join("")).toContain("“Đi.”");
});

test("a dropped line is removed whole", () => {
  expect(removed("a\n\n...\n\nb", "a\n\nb")).toEqual(["...\n\n"]);
});

test("right-hand lines carry the left-hand numbers", () => {
  // left lines 3 and 4 are gone; then the right adds two lines after left line 6
  expect(rightNumbers([{ a0: 3, a1: 5, b0: 3, b1: 3 }], 4)).toEqual(["1", "2", "5", "6"]);
  expect(rightNumbers([{ a0: 2, a1: 3, b0: 2, b1: 4 }], 5)).toEqual(["1", "2", "+", "3", "4"]);
  expect(rightNumbers([], 2)).toEqual(["1", "2"]);
});
