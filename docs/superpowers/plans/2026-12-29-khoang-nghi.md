# Khoảng nghỉ trong audio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rút ngắn khoảng nghỉ quá dài lúc ghép chương, theo ba mức chỉnh được cho từng provider TTS, phụ đề vẫn khớp tiếng.

**Architecture:** Một module thuần tìm và rút khoảng im trên PCM, chạy theo từng lượt đọc ngay trước khi mã hoá mp3. Cache giọng không đổi, nên đổi mức nghỉ không phải gọi lại provider. Cấu hình nằm ở khoá `pauses` của `config.json`, worker đọc lại ở đầu mỗi chương.

**Tech Stack:** TypeScript, ffmpeg (đã có), React, vitest, playwright-core (e2e). Không thêm dependency.

**Spec:** `docs/superpowers/specs/2026-12-29-khoang-nghi-design.md`

## Global Constraints

- Làm trên nhánh `khoang-nghi`. Không sửa gì trong `.github/workflows/`.
- Edge mặc định `{ sentence: 450, paragraph: 650, scene: 1200 }` mili giây. Provider tự thêm mặc định giữ nguyên. Mỗi mức từ 100 đến 3000.
- Ngưỡng tìm chỗ im: ô 10 ms, RMS dưới -45 dBFS, liên tục từ 120 ms. Làm mượt 5 ms mỗi bên mối nối. Giữ 60% ở đầu, 40% ở cuối.
- Chỉ rút ngắn, không bao giờ kéo dài. Không cắt ô nào có tiếng.
- Chế độ giữ nguyên phải cho PCM và `.srt` giống hệt hiện nay.
- Văn bản lượt gửi, `pauseAfterMs`, khoá cache và `CHUNKER_VERSION` không đổi. Không sửa file trong cache giọng.
- Đổi mức nghỉ không làm chương "lệch", không đổi schema thư viện.
- Đọc và ghi `config.json` chỉ qua `src/core/user-config.ts`. `core/media` và `core/providers` không import `core/library`.
- Chữ cho người dùng và tài liệu là tiếng Việt; comment trong code là tiếng Anh.

## Review Focus

1. Lượt đọc im hoàn toàn (provider giả của mọi test và e2e hiện có): giữ nguyên, không bị cắt thành rỗng (Task 1, Task 2).
2. Âm cuối nhẹ dần rồi mới im: phần nhỏ dần còn nguyên, không nghe cụt (Task 1).
3. Phụ đề của câu bắt đầu ngay sau một chỗ vừa rút: hiện đúng lúc tiếng bắt đầu, không sớm hay muộn theo tổng đã cắt (Task 2).
4. `config.json` có `pauses` sai kiểu (`"edge": "x"`, số âm, thiếu một mức): vẫn tạo audio với mức mặc định (Task 3).
5. Người dùng gõ `0,45`, `.5`, để trống, hoặc `99`: hiểu đúng hoặc báo lỗi tiếng Việt ngay ở ô đó, không lưu giá trị sai (Task 4).

---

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

### Task 2: Áp dụng lúc ghép chương, phụ đề dời theo

**Files:**
- Modify: `src/core/text/chunker.ts`, `src/core/pipeline.ts`, `src/core/media/ffmpeg.ts`, `src/core/providers/fake.ts`
- Test: `src/core/text/chunker.test.ts`, `src/core/pipeline.pauses.test.ts` (tạo mới)

**Interfaces:**
- Consumes: Task 1.
- Produces:

```ts
// chunker.ts: Chunk has one more field
/** Code-point offsets in `text` right after the last character of every paragraph that ends in this chunk. */
paragraphEnds: number[];
// pipeline.ts
export type ConvertOptions = { /* … */ pauses?: Pauses | null }; // absent or null = as the provider read it
// fake.ts
export type FakeOptions = { /* … */ tone?: boolean }; // audible: a tone per clause, with edge-like pauses
```

- [ ] **Step 1: Viết test hỏng cho `paragraphEnds`**

```ts
test("paragraphEnds marks where each paragraph of the chunk ends", () => {
  const ends = (s: string, max: number) => chunkParagraphs(splitParagraphs(cleanText(s)), max).map((c) => [c.text, c.paragraphEnds]);
  expect(ends("Tên\n\nMột hai.\n\nBa bốn.", 100)).toEqual([["Tên.", [4]], ["Một hai. Ba bốn.", [8, 16]]]);
  expect(ends("Tên\n\nMột hai ba. Bốn năm sáu.", 12)).toEqual([["Tên.", [4]], ["Một hai ba.", []], ["Bốn năm sáu.", [12]]]);
  expect(ends("Tên\n\n***\n\nHết.", 100)[1]).toEqual(["***", []]);
});
```

Test nào so sánh nguyên `Chunk` thì thêm trường mới. Test fingerprint và golden phải qua mà **không sửa** giá trị mong đợi.

- [ ] **Step 2: Cho `FakeProvider` chế độ `tone`**

Mỗi lượt gồm: 140 ms im; mỗi vế (tách ở `,;:` và cuối câu) là sóng 440 Hz biên độ 8000, 60 ms mỗi chữ-số chia cho `rate`; 300 ms im sau vế giữa câu, 900 ms sau câu, 840 ms ở cuối lượt. `sentences` trả đúng lúc bắt đầu và độ dài phần có tiếng của từng câu. `getProvider` tạo provider giả với `tone: true` khi `env.N2A_FAKE_TONE === "1"`. Không đặt thì đầu ra của provider giả giữ nguyên từng byte.

- [ ] **Step 3: Viết test hỏng** trong `pipeline.pauses.test.ts`, theo cách dựng của `pipeline.subtitles.test.ts`

Văn bản: `Chương 1: Tên`, `Câu một, vế hai. Câu hai.`, `Câu ba.`, `***`, `Câu bốn.` Đọc lại mp3 thành PCM rồi đo bằng `findSilences`, sai số 60 ms vì mã hoá mp3.
- `pauses` = 450/650/1200: các chỗ nghỉ lần lượt là 1200 (sau tiêu đề), 300 (phẩy), 450 (hết câu), 650 (hết đoạn), 1200 (ngắt cảnh).
- Mốc bắt đầu của từng cue cách lúc tiếng của câu đó bắt đầu không quá 60 ms; cue không chồng nhau; cue cuối không vượt `durationS`.
- `maxChunkChars: 12` (đoạn bị chia nhiều lượt): chỗ nối ở cuối câu là 450, không có chỗ nghỉ nào dài hơn 1200.
- `sentences: false`: chỗ nghỉ trong lượt không quá 450, `chunksSelfSplit` bằng `chunksTotal`, cue vẫn không chồng nhau.
- `pauses: null` và không truyền `pauses`: `.srt` và mp3 giống hệt nhau từng byte.
- Chạy lần một không có `pauses`, lần hai có, cùng `workRoot` và `keepWork`: lần hai `provider.calls` rỗng, `chunksFromCache` bằng `chunksTotal`, audio ngắn hơn, nội dung file trong cache không đổi.
- Provider giả mặc định (im hoàn toàn) với `pauses`: `durationS` và `.srt` giống khi không có `pauses`.

Run: `npx vitest run src/core/pipeline.pauses.test.ts src/core/text`
Expected: FAIL.

- [ ] **Step 4: Nối vào `convert`**

- Tách phần giải nén một file của `decodeToPcm` thành hàm dùng chung. Không có `pauses` thì đi đúng đường hiện nay.
- `after` của một lượt: `scene` khi `pauseAfterMs` là `LONG_PAUSE_MS` hoặc ngay sau nó là dòng ngắt cảnh; `paragraph` khi là `PARAGRAPH_PAUSE_MS`; bằng 0 thì `sentence` nếu `endsSentence(text)`, ngược lại `null`.
- `marks` lấy từ `alignSentences`: giữa hai câu liền nhau, mức là `paragraph` khi vị trí cuối câu trước (bỏ khoảng trắng cuối) nằm trong `paragraphEnds`, ngược lại `sentence`. `alignSentences` trả `null` thì `marks` là `null`.
- Phụ đề: đưa `timeChunk` các mốc câu đã qua `at`, cùng `startMs` và `audioMs` mới.

- [ ] **Step 5: Chạy lại, thấy qua, rồi commit**

Run: `npm run typecheck && npx vitest run src/core`
Expected: PASS, các test pipeline cũ không phải sửa.

```bash
git add src/core && git commit -m "feat(pipeline): rút khoảng nghỉ lúc ghép chương, phụ đề dời theo"
```

---

### Task 3: Cấu hình theo provider, worker và IPC

**Files:**
- Create: `src/core/providers/pauses.ts`
- Modify: `src/core/providers/config.ts` (`writeEntry`), `src/core/library/worker.ts`, `src/main/api.ts`, `src/main/controller.ts`
- Test: `src/core/providers/pauses.test.ts`, `src/core/library/jobs.test.ts`, `src/main/controller.test.ts`

**Interfaces:**
- Consumes: `Pauses` (Task 1), `ConvertOptions.pauses` (Task 2).
- Produces:

```ts
export const PAUSE_MIN_MS = 100, PAUSE_MAX_MS = 3000;
export const SHORT_PAUSES: Pauses; // 450 / 650 / 1200
export function defaultPauses(id: string): Pauses | null;                    // edge → SHORT_PAUSES, others → null
export function readPauses(id: string, env?: Env): Pauses | null;            // the saved entry when valid, else the default
export function savePauses(id: string, value: Pauses | null, env?: Env): Promise<void>;
// worker RunOptions
pausesFor?: (providerId: string) => Pauses | null; // default: readPauses
// IPC
pauses(id): { value: Pauses | null; default: Pauses | null; suggested: Pauses }
savePauses(id, value: Pauses | null): null
```

- [ ] **Step 1: Viết test hỏng cho `pauses.ts`**

- Không có file, không có khoá: `edge` cho 450/650/1200, `c-ab12cd` cho `null`.
- Đã lưu `null` cho `edge`: trả `null`, không trả mặc định.
- `test.each` các mục hỏng: `"x"`, `[]`, `{ sentence: 450 }`, `{ sentence: -1, paragraph: 650, scene: 1200 }`, `{ sentence: 450.5, … }`, `{ sentence: 3001, … }`, và `pauses` là mảng: trả mặc định, không ném lỗi.
- `savePauses` giữ nguyên `library`, `providers`, `ai`, khoá lạ và mục của provider khác.
- Lưu giá trị bằng mặc định thì xoá mục của provider đó; khoá `pauses` rỗng thì bỏ luôn khoá.
- `savePauses` với giá trị ngoài khoảng ném `InputError` `Mỗi mức nghỉ phải từ 0,1 đến 3 giây.` và không ghi gì.
- `removeCustomProvider` xoá mục `pauses` của nó trong cùng một lần ghi.

- [ ] **Step 2: Viết test hỏng cho worker** trong `jobs.test.ts`

Dùng `FakeProvider({ tone: true })`:
- Truyện dùng Edge: worker đưa mức của `edge` vào `convert`, audio ngắn hơn khi `pausesFor` trả `null`.
- Đổi mức giữa hai chương của cùng một job: chương sau dùng mức mới.
- Tạo xong, đổi mức: chương vẫn `co-audio`, `voiceCache` vẫn `san-sang`. Tạo lại chương đó: provider không bị gọi, `durationS` đổi.

- [ ] **Step 3: Viết test hỏng cho IPC** trong `controller.test.ts`

- `pauses("edge")` trả đủ ba trường, không phát `changed` (thêm vào `READS`).
- `savePauses` từ chối id không phải provider TTS bằng `InputError`, và giá trị sai kiểu bằng câu tiếng Việt ở Step 1.

- [ ] **Step 4: Chạy, thấy hỏng; viết code; chạy lại, thấy qua; commit**

`pausesFor` được gọi theo `eff.provider` trong `runChapter`, cùng chỗ tạo provider.

Run: `npm run typecheck && npx vitest run src/core/providers src/core/library src/main src/boundaries`
Expected: PASS.

```bash
git add src && git commit -m "feat(provider): cấu hình khoảng nghỉ theo provider, worker áp dụng từng chương"
```

---

### Task 4: Hộp thoại "Khoảng nghỉ"

**Files:**
- Create: `src/renderer/src/PauseDialog.tsx`
- Modify: `src/renderer/src/SettingsScreen.tsx`, `src/renderer/src/view.ts`, `src/renderer/src/styles.css`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: IPC của Task 3.
- Produces:

```ts
export function PauseDialog(p: { id: string; label: string; builtin: boolean; onClose: () => void }): JSX.Element;
// view.ts
export function parseSeconds(text: string): number | null; // → whole ms within 100..3000, else null
export function secondsText(ms: number): string;           // 450 → "0,45", 1200 → "1,2", 1000 → "1"
```

- [ ] **Step 1: Viết test hỏng**

```ts
test.each<[string, number | null]>([
  ["0,45", 450], ["0.45", 450], [" 1,2 ", 1200], [".5", 500], ["3", 3000], ["0,1", 100],
  ["", null], ["99", null], ["0,05", null], ["-1", null], ["1,2,3", null], ["abc", null],
])("parseSeconds(%j)", (t, ms) => expect(parseSeconds(t)).toBe(ms));
test.each([[450, "0,45"], [1200, "1,2"], [1000, "1"]])("secondsText(%i)", (ms, t) => expect(secondsText(ms)).toBe(t));
```

Run: `npx vitest run src/renderer/src/view.test.ts`
Expected: FAIL.

- [ ] **Step 2: Viết hai hàm, chạy lại, thấy PASS**

- [ ] **Step 3: Viết `PauseDialog.tsx`** theo hình trong mục "Giao diện" của spec, bằng `Modal`, `useCloseGuard`, `useUi` sẵn có

- Hai lựa chọn `Rút ngắn` và `Giữ nguyên như provider đọc`. Chọn cái sau thì ba ô bị tắt nhưng giữ số đang có.
- Nhãn ô: `Hết câu`, `Hết đoạn`, `Ngắt cảnh`. Ô sai hiện `Nhập từ 0,1 đến 3 giây.` ngay dưới ô (`aria-invalid`), và nút Lưu bị tắt.
- `Về mặc định` đưa biểu mẫu về `default`, chưa lưu. Khi `value` là `null` mà bật `Rút ngắn` thì điền `suggested`.
- Dòng giải thích: `Chỉ rút ngắn chỗ nghỉ dài hơn mức này. Áp dụng cho chương tạo từ bây giờ, audio cũ giữ nguyên.` Provider tự thêm có thêm dòng: `Provider này không gửi mốc câu, nên trong mỗi lượt đọc chỉ dùng mức hết câu.`
- Lưu xong báo `Đã lưu khoảng nghỉ của <tên>.`

- [ ] **Step 4: Thêm nút `Khoảng nghỉ`** vào mỗi hàng provider TTS trong `SettingsScreen.tsx`, trước nút `Giọng` hoặc `Sửa`. Hàng provider ảnh và văn bản không có nút này.

- [ ] **Step 5: Kiểm và commit**

Run: `npm run typecheck && npx vitest run src/renderer && npm run build:app`
Expected: PASS.

```bash
git add src && git commit -m "feat(ui): hộp thoại Khoảng nghỉ cho provider TTS"
```

---

### Task 5: E2e, tài liệu và kiểm toàn bộ

**Files:**
- Create: `scripts/e2e/flows/pauses.mjs`
- Modify: `scripts/e2e/flows/run-all.mjs`, `AGENTS.md`, `README.md`, `docs/ROADMAP.md`, `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md`

- [ ] **Step 1: Viết `pauses.mjs`** và thêm `"pauses"` vào `run-all.mjs`

Đặt `N2A_FAKE_TONE=1`. Chương gồm 6 câu trong 3 đoạn. Khi chờ kết quả, đọc trạng thái và `audio_duration` trong DB, không đọc file lúc đang ghi.
1. Tạo audio, ghi độ dài A.
2. Cài đặt, hàng Edge, `Khoảng nghỉ`: ba ô là `0,45`, `0,65`, `1,2`.
3. Gõ `9` vào `Hết câu`: hiện `Nhập từ 0,1 đến 3 giây.`, nút Lưu tắt.
4. Chọn `Giữ nguyên như provider đọc`, Lưu. `config.json` có `pauses.edge` là `null`. Chương vẫn `co-audio`.
5. Chọn chương đó, Tạo audio: độ dài B lớn hơn A.
6. Mở lại hộp thoại, `Về mặc định`, Lưu, tạo lại: độ dài bằng A (sai số 0,05 giây), `config.json` không còn khoá `pauses`.
7. Không có lỗi trong console.

Run: `npm run build:app && npm run build:e2e-tools && xvfb-run -a node scripts/e2e/flows/pauses.mjs`
Expected: `pauses OK`.

- [ ] **Step 2: Cập nhật tài liệu**

- `AGENTS.md`: một mục "Pauses": khoá `pauses`, mặc định, ngưỡng, lượt im hoàn toàn được giữ nguyên, đổi mức không đụng cache hay trạng thái, `N2A_FAKE_TONE`.
- `docs/nghiep-vu.md`: bước 4 và bước 10 (khoảng lặng 0,6 và 1,5 giây giờ chỉ đúng ở chế độ giữ nguyên).
- `docs/ROADMAP.md`: mục 8.2 đã xong phần code; việc còn mở là người nghe lại trên chương Edge thật ở tốc độ 1.0 và 1.5, và nghe một chỗ ngắt cảnh. Thêm spec vào danh sách.
- `README.md` và `docs/thiet-ke-he-thong.md`: cách chỉnh và module mới.

- [ ] **Step 3: Kiểm toàn bộ, đủ cả ba lệnh, rồi commit**

Run: `npm run check && xvfb-run -a npm run test:e2e:app && xvfb-run -a npm run test:e2e:flows`
Expected: tất cả PASS, gồm bước smoke của `npm run check`.

```bash
git add -A && git commit -m "test(e2e): luồng khoảng nghỉ, cập nhật tài liệu"
```
