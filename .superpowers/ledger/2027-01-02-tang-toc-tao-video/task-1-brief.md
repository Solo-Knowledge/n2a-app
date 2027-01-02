### Task 1: Chia đoạn (thuần tính toán)

**Files:**
- Create: `src/core/media/audio-parts.ts`
- Test: `src/core/media/audio-parts.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const PART_MS = 600_000;
  export const PART_PRE_MS = 1024;
  export const PART_POST_MS = 128;
  /** [startMs, endMs) is what the part contributes; [fromMs, toMs) is what it mixes and encodes. */
  export type AudioPart = { startMs: number; endMs: number; fromMs: number; toMs: number; dropFrames: number; keepFrames: number | null };
  export function planParts(totalMs: number, partMs?: number): AudioPart[];
  /** Chapters overlapping [fromMs, toMs); `offsetMs` = fromMs minus the start of chapter `first`. `lengthsMs` include the gaps. */
  export function partChapters(lengthsMs: number[], fromMs: number, toMs: number): { first: number; count: number; offsetMs: number };
  /** Concat list that starts with the looped item playing at `fromMs`, and how far into it to seek. */
  export function loopWindow(items: { path: string; durationS: number }[], fromMs: number, toMs: number): { list: string; seekS: number };
  ```

- [ ] **Step 1: Viết test hỏng**

```ts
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
  expect(partChapters(len, 0, 10_000)).toEqual({ first: 0, count: 1, offsetMs: 0 });       // ends exactly on a boundary
  expect(partChapters(len, 10_000, 20_001)).toEqual({ first: 1, count: 2, offsetMs: 0 });  // starts exactly on a boundary
  expect(partChapters(len, 25_000, 40_000)).toEqual({ first: 2, count: 1, offsetMs: 5_000 }); // inside one long chapter
});
test("loopWindow", () => {
  const items = [{ path: "a", durationS: 4 }, { path: "b", durationS: 6 }];
  const w = loopWindow(items, 25_000, 32_000); // 25 s = two rounds + 5 s -> 1 s into b
  expect(w.seekS).toBeCloseTo(1, 6);
  expect(w.list.split("\n").filter((l) => l.startsWith("file"))).toEqual(["file 'b'", "file 'a'"]);
});
```

- [ ] **Step 2: Chạy** `npx vitest run src/core/media/audio-parts.test.ts`. Mong đợi: FAIL (chưa có module).
- [ ] **Step 3: Cài đặt.** Khung = ms × 3 / 64. Chuyển phần escape đường dẫn của `loopList` thành hàm dùng chung để `loopWindow` không viết lại; `loopList` cho luồng hình giữ nguyên hành vi. `loopWindow` tính phần dư theo tổng độ dài một vòng, không lặp từ 0.
- [ ] **Step 4: Chạy lại.** Mong đợi: PASS.
- [ ] **Step 5: Commit** `feat(media): chia phần tiếng của video thành đoạn khớp khung AAC`

