### Task 1: Tìm và rút khoảng im

**Files:**
- Create: `src/core/media/pauses.ts`
- Test: `src/core/media/pauses.test.ts`

**Interfaces:**

```ts
export type PauseLevel = "sentence" | "paragraph" | "scene";
export type Pauses = Record<PauseLevel, number>; // ms
/** Between two sentences: the first ends at `fromMs`, the next starts at `toMs` (from the start of the segment). */
export type PauseMark = { fromMs: number; toMs: number; level: PauseLevel };
export type VoiceSegment = {
  pcm: Int16Array;            // 24 kHz mono
  marks: PauseMark[] | null;  // null = the provider gave no usable sentence times
  after: PauseLevel | null;   // what the join after this segment is; null = cut inside a sentence
  pauseMs: number;            // silence the app adds after it today
};
export type ShapedSegment = {
  startMs: number;            // where the segment starts in the result
  audioMs: number;            // its length in the result, without the app's pause
  at(ms: number): number;     // old position in the segment → new one, both from the segment's start
};
/** Samples [from, to) of every silence of at least 120 ms. */
export function findSilences(pcm: Int16Array): { from: number; to: number }[];
/** Writes the segments one after the other with their pauses shortened. Holds at most two segments in memory. */
export function shapePauses(
  segments: AsyncIterable<VoiceSegment>, pauses: Pauses, write: (pcm: Int16Array) => Promise<void>,
): Promise<{ layout: ShapedSegment[]; totalMs: number }>;
```

- [ ] **Step 1: Viết test hỏng**

Trong file test có hai hàm dựng: `tone(ms)` (sóng 440 Hz, biên độ 8000) và `hush(ms)` (toàn 0), nối bằng `join(...)`. `shape(segs, pauses)` gom kết quả của `write` thành một `Int16Array`. `silencesMs(pcm)` trả độ dài các chỗ im theo ms.

```ts
const P = { sentence: 450, paragraph: 650, scene: 1200 };
const seg = (pcm: Int16Array, o: Partial<VoiceSegment> = {}): VoiceSegment => ({ pcm, marks: [], after: "paragraph", pauseMs: 600, ...o });

test("inside a segment: sentence and paragraph pauses are cut to their level, commas stay", async () => {
  const pcm = join(tone(1000), hush(300), tone(1000), hush(900), tone(1000), hush(900), tone(1000));
  const marks: PauseMark[] = [{ fromMs: 2300, toMs: 3200, level: "sentence" }, { fromMs: 4200, toMs: 5100, level: "paragraph" }];
  const r = await shape([seg(pcm, { marks, pauseMs: 0 })], P);
  expect(silencesMs(r.pcm)).toEqual([300, 450, 650]);
  expect(r.layout[0]!.at(1300)).toBe(1300);
  expect(r.layout[0]!.at(3200)).toBeCloseTo(2750, 0);
  expect(r.layout[0]!.at(5100)).toBeCloseTo(4400, 0);
  expect(r.layout[0]!.audioMs).toBeCloseTo(5400, 0);
});
test.each<[PauseLevel | null, number, number]>([
  ["paragraph", 600, 650], ["scene", 1500, 1200], ["scene", 3600, 1200], ["sentence", 0, 450], [null, 0, 980],
])("a join (%s, app pause %i) counts tail, app pause and next head as one: %i ms", async (after, pauseMs, want) => {
  const r = await shape([seg(join(tone(1000), hush(840)), { after, pauseMs }), seg(join(hush(140), tone(1000)), { pauseMs: 0 })], P);
  expect(silencesMs(r.pcm)).toEqual([want]);
  expect(r.layout[1]!.startMs + r.layout[1]!.at(140)).toBeCloseTo(1000 + want, 0);
});
test("never longer than today", async () => {
  const r = await shape([seg(join(tone(1000), hush(100)), { pauseMs: 200 }), seg(tone(1000), { pauseMs: 0 })], P);
  expect(silencesMs(r.pcm)).toEqual([300]);
});
```

Thêm test, mỗi dòng một test:
- `marks: null`: chỗ im 900 thành 450, chỗ im 300 giữ nguyên.
- Phần im đầu của lượt đầu tiên giữ nguyên; phần im cuối của lượt cuối cùng cộng khoảng app chèn rút về mức `after`.
- Lượt toàn 0, và lượt toàn 0 nằm giữa hai lượt có tiếng: mẫu, `audioMs` và `pauseMs` của nó giữ nguyên.
- Tiếng nền liên tục biên độ 400 dưới lời đọc: đầu ra giống đầu vào, khoảng app chèn vẫn rút theo mức.
- Tiếng nhỏ dần 300 ms từ 8000 về 0 rồi im 900 ms: các mẫu từ đầu tới điểm im đầu tiên theo `findSilences` giữ nguyên từng giá trị.
- Ngoài vùng 5 ms mỗi bên mối nối, mọi mẫu còn lại bằng mẫu gốc tương ứng, và không có bước nhảy nào ở mối nối lớn hơn bước nhảy lớn nhất của đầu vào.
- `at` không giảm trên lưới 10 ms; vị trí nằm trong phần bị cắt cho ra đúng chỗ cắt.
- Không có lượt nào: `layout` rỗng, `totalMs` 0.

- [ ] **Step 2: Chạy test, thấy hỏng**

Run: `npx vitest run src/core/media/pauses.test.ts`
Expected: FAIL vì chưa có `./pauses`.

- [ ] **Step 3: Viết `pauses.ts`**

- Chỗ im thuộc **đầu** lượt khi bắt đầu trong 50 ms đầu, thuộc **cuối** lượt khi kết thúc trong 50 ms cuối. Còn lại là chỗ nghỉ bên trong.
- Chỗ nghỉ bên trong khớp một `mark` khi `fromMs` hoặc `toMs` nằm trong khoảng của nó nới 350 ms mỗi bên. Khớp nhiều thì lấy mức dài nhất. Không khớp thì giữ nguyên; `marks` là `null` thì mọi chỗ dùng `sentence`.
- Chỗ nối: ghép phần im cuối, `pauseMs` mẫu 0 và phần im đầu lượt sau thành một dải rồi rút như một chỗ nghỉ. Khi `after` là `null` hoặc một trong hai lượt không có tiếng thì giữ nguyên cả ba phần.
- `startMs` của lượt sau là vị trí của mẫu đầu tiên còn lại của lượt đó. Mẫu bị cắt ở đầu lượt có `at` bằng 0.

- [ ] **Step 4: Chạy lại, thấy qua, rồi commit**

Run: `npx vitest run src/core/media/pauses.test.ts && npm run typecheck`
Expected: PASS.

```bash
git add src/core/media && git commit -m "feat(media): tìm và rút khoảng im trong PCM"
```

---

