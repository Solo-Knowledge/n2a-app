import { expect, test } from "vitest";
import { nextPlayable, prevPlayable, previousTarget, resumePoint, type PlayItem } from "./player";

const items: PlayItem[] = [
  { id: 10, position: 1, playable: true },
  { id: 11, position: 2, playable: false },
  { id: 12, position: 3, playable: true },
  { id: 13, position: 4, playable: false },
];

test("next skips chapters without video and stops at the end", () => {
  expect(nextPlayable(items, 10)).toBe(12);
  expect(nextPlayable(items, 12)).toBeNull();
  expect(nextPlayable(items, 99)).toBeNull();
});

test("previous: restart after 3 s, else the earlier chapter with video", () => {
  expect(prevPlayable(items, 12)).toBe(10);
  expect(previousTarget(items, 12, 3.5)).toEqual({ chapterId: 12, seconds: 0 });
  expect(previousTarget(items, 12, 3)).toEqual({ chapterId: 10, seconds: 0 });
  expect(previousTarget(items, 10, 1)).toEqual({ chapterId: 10, seconds: 0 });
});

test("resume goes back 3 s, moves on near the end, restarts when the video got shorter", () => {
  expect(resumePoint(items, { chapterId: 12, seconds: 100 }, 600)).toEqual({ chapterId: 12, seconds: 97 });
  expect(resumePoint(items, { chapterId: 12, seconds: 1 }, 600)).toEqual({ chapterId: 12, seconds: 0 });
  expect(resumePoint(items, { chapterId: 10, seconds: 597 }, 600)).toEqual({ chapterId: 12, seconds: 0 });
  expect(resumePoint(items, { chapterId: 12, seconds: 597 }, 600)).toBeNull();
  expect(resumePoint(items, { chapterId: 12, seconds: 900 }, 600)).toEqual({ chapterId: 12, seconds: 0 });
  expect(resumePoint(items, { chapterId: 11, seconds: 50 }, null)).toEqual({ chapterId: 12, seconds: 0 });
  expect(resumePoint(items, { chapterId: 99, seconds: 5 }, null)).toEqual({ chapterId: 10, seconds: 0 });
});
