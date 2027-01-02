# Tăng tốc tạo video Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tạo video ghép nhanh hơn khoảng 10 lần bằng cách mã hoá phần tiếng thành nhiều đoạn song song, không hở tiếng ở chỗ nối và không lệch mốc chương.

**Architecture:** `renderVideo` giữ nguyên vai trò nhưng chạy hai bước. Bước 1 chia dòng thời gian thành các đoạn 10 phút khớp biên khung AAC; mỗi đoạn là một tiến trình ffmpeg (trộn + mã hoá ra ADTS), nhiều đoạn chạy cùng lúc. Bước 2 nối các đoạn thành một file `.aac`, rồi một ffmpeg chép thẳng hình và tiếng vào `.mp4`.

**Tech Stack:** TypeScript, Node 24, ffmpeg ≥ 6 (bản Windows đi kèm là 6.1.1), vitest.

**Spec:** `docs/superpowers/specs/2026-12-14-giai-doan-7-video-ghep-design.md` (mục tiêu: video 4 giờ ≤ 5 phút). ROADMAP 7b đã dự kiến cách này nếu không đạt mục tiêu.

## Số đo làm căn cứ (2027-01-02, i5-13400F, Windows, ffmpeg 6.1.1, giọng thật)

Các số này đo khi máy đang chạy game và một job video khác.

| Khâu | Tốc độ so với thời gian thực |
|---|---|
| Giải mã + trộn + limiter | 317x |
| Thêm AAC `fast` (hiện tại) | 24–26x |
| AAC `twoloop` (mặc định) | 31–33x |
| AAC `twoloop`, 8 tiến trình | 220x |
| Chép hình + tiếng vào `.mp4` trên SSD | 650x |

Job thật 497 chương (39 giờ) chạy ~13,5x, tức gần 3 giờ. Dự tính sau khi sửa: ~11 phút mã hoá + ~4 phút ghép ≈ **15 phút**.

Bản thử đã so từng mẫu với cách một tiến trình: lệch 0 mẫu, tổng số mẫu bằng nhau, không có bước nhảy ở chỗ nối.

## Global Constraints

- Tiếng ra giữ AAC 160 kbit/s, 48 kHz, stereo. Bỏ `-aac_coder fast`, dùng `twoloop` (mặc định). Không đổi `normalizeVideo`, `normalizeSound`.
- Không dùng `aac_mf`: chỉ có trên Windows và chưa kiểm chất lượng.
- Khung AAC = 1024 mẫu ở 48 kHz. Mọi biên đoạn là bội của **64 ms** (= 3 khung, số mili giây nguyên).
- `PART_MS = 600_000`, `PART_PRE_MS = 1024` (48 khung mồi), `PART_POST_MS = 128`.
- Số tiến trình cùng lúc: `min(8, max(1, floor(availableParallelism() / 2)))`, để máy còn dùng được.
- Chạy được với ffmpeg 6, 7, 8. Không thêm dependency, không đổi schema, IPC hay giao diện.
- `core/media` không import `core/library`. Chú thích code bằng tiếng Anh, thông báo lỗi bằng tiếng Việt.
- Huỷ hoặc lỗi: chờ **mọi** tiến trình con đóng hẳn rồi mới trả lỗi (Windows không xoá được file đang mở).

## Review Focus

- Âm thanh nền là nhạc và lặp nhiều vòng: không có tiếng "tách" ở chỗ nối đoạn (Task 2, Task 3).
- Một đoạn lỗi khi các đoạn khác đang chạy: job báo đúng lỗi của đoạn đó, không còn ffmpeg nào sót (Task 3).
- Chỗ nối rơi đúng khoảng lặng giữa hai chương hoặc đúng ranh giới chương: không mất, không lặp tiếng (Task 1, Task 3).
- Một chương dài hơn một đoạn (ví dụ 25 phút): các đoạn nằm trọn trong chương vẫn đúng (Task 1, Task 3).
- Video ngắn hơn một đoạn, hoặc phần dư cuối rất ngắn: vẫn đúng độ dài (Task 1).

## Các file

| File | Việc |
|---|---|
| `src/core/media/audio-parts.ts` (mới) | Thuần tính toán: chia đoạn, chọn chương, danh sách lặp có điểm bắt đầu |
| `src/core/media/pool.ts` (mới) | Chạy tối đa N việc cùng lúc, lỗi thì huỷ và chờ hết |
| `src/core/media/video.ts` | `audioGraph` nhận cửa sổ thời gian; `renderVideo` hai bước |
| `src/core/media/audio-parts.test.ts`, `pool.test.ts`, `render.test.ts` | Test |
| `AGENTS.md`, `docs/ROADMAP.md`, `docs/thiet-ke-he-thong.md`, spec giai đoạn 7 | Tài liệu |

---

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

### Task 2: `audioGraph` theo cửa sổ thời gian

**Files:**
- Modify: `src/core/media/video.ts` (`audioGraph`, `OUT_AAC_ARGS`, chỗ gọi trong `renderVideo` và `renderMixPreview`)
- Test: `src/core/media/render.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export function audioGraph(o: {
    lengthsMs: number[];                 // each chapter with its gap already added
    inputs: { original: number | null; sound: number | null; firstChapter: number }; // ffmpeg input indexes
    volume: RenderInput["volume"];
    window?: { offsetMs: number; lengthMs: number }; // applied to the joined voice
  }): string;
  ```
  Lớp có index `null` hoặc âm lượng 0 thì bỏ. `OUT_AAC_ARGS` = `-c:a aac -b:a 160k -ar 48000 -ac 2`.

- [ ] **Step 1: Sửa và thêm test** (test `audioGraph` cũ chuyển sang chữ ký mới, giữ nguyên các khẳng định)

```ts
test("audioGraph cuts the joined voice to the window, sample exact", () => {
  const g = audioGraph({ lengthsMs: [2500, 2000], inputs: { original: null, sound: null, firstChapter: 0 }, volume: vol, window: { offsetMs: 64, lengthMs: 1000 } });
  expect(g).toContain("atrim=start_sample=3072:end_sample=51072,asetpts=PTS-STARTPTS");
});
test("looped layers follow timestamps so they do not drift on every loop", () => {
  const g = audioGraph({ lengthsMs: [2000], inputs: { original: 0, sound: 1, firstChapter: 2 }, volume: { voice: 100, sound: 25, original: 50 } });
  expect(g.match(/aresample=48000:async=1:min_hard_comp=0\.001:first_pts=0/g)).toHaveLength(2);
});
test("the mix is encoded with the default AAC coder", () => {
  expect(OUT_AAC_ARGS.join(" ")).toBe("-c:a aac -b:a 160k -ar 48000 -ac 2");
});
```

- [ ] **Step 2: Chạy** `npx vitest run src/core/media/render.test.ts`. Mong đợi: 3 test mới FAIL.
- [ ] **Step 3: Cài đặt.** `atrim` cửa sổ đặt ngay sau `concat`, trước `volume`. Chỉ hai lớp lặp dùng `async`; giọng thì không. Sửa comment của `OUT_AAC_ARGS`: trên giọng thật `fast` chậm hơn khoảng 20%. `renderVideo` vẫn một tiến trình ở task này.
- [ ] **Step 4: Chạy lại** cả `render.test.ts` và `src/core/library/video*.test.ts`. Mong đợi: PASS.
- [ ] **Step 5: Commit** `perf(media): bỏ AAC fast, lớp nền lặp theo mốc thời gian`

### Task 3: Mã hoá song song và ghép

**Files:**
- Create: `src/core/media/pool.ts`, `src/core/media/pool.test.ts`
- Modify: `src/core/media/video.ts` (`renderVideo`)
- Test: `src/core/media/render.test.ts`

**Interfaces:**
- Consumes: mọi hàm của Task 1, `audioGraph` của Task 2, `runTool`, `graphOptionOf`.
- Produces:
  ```ts
  /** Runs `job` over 0..count-1, at most `limit` at once. On the first failure aborts the rest, waits for all to settle, then throws that first error. */
  export function runPool(count: number, limit: number, job: (i: number, signal: AbortSignal) => Promise<void>, signal?: AbortSignal): Promise<void>;
  export function encodeParallelism(cpus?: number): number; // video.ts
  ```
  `renderVideo` giữ chữ ký và kết quả; tham số `o` thêm `partMs?: number` và `parallel?: number` (cho test).

- [ ] **Step 1: Viết test hỏng cho `runPool` và `encodeParallelism`**
  - `limit = 3`, 10 việc: số việc đang chạy cao nhất là 3, mỗi index chạy đúng một lần.
  - Việc 2 ném `new Error("x")` trong khi 2 việc khác đang chờ `signal`: promise bị từ chối bằng đúng lỗi `x`, và lúc đó cả hai việc kia đã kết thúc (kể cả khi chúng mất thêm 50 ms để dừng).
  - `signal` ngoài bị huỷ: từ chối bằng `signal.reason`, không bắt đầu việc mới.
  - `encodeParallelism`: 1→1, 2→1, 4→2, 16→8, 64→8.

- [ ] **Step 2: Viết test chỗ nối** trong `render.test.ts`. Dựng cùng đầu vào hai lần, `partMs: 64_000_000` (một đoạn) và `partMs: 3_200`, giải mã tiếng ra `f32le` rồi so:

```ts
// chapters 3.1 s, 9 s, 3.3 s: joins fall inside the long chapter as well as near the gaps
expect(many.length).toBe(one.length);
for (let b = 3_200; b < totalMs; b += 3_200) expect(maxAbsDiff(one, many, b * 48 - 2048, b * 48 + 2048)).toBeLessThan(0.02);
```
  Chạy cho ba bản trộn: chỉ giọng; giọng + nền 220 Hz dài 2 s lặp; giọng + tiếng gốc của video. Ngưỡng 0,02 có thể chỉnh theo số đo, nhưng phải chứng minh test bắt lỗi: tạm bỏ `async=1` thì bản nền lặp phải FAIL, tạm giảm `dropFrames` 1 khung thì cả ba phải FAIL.

- [ ] **Step 3: Viết test lỗi và tiến độ**
  - Chương 2 là file hỏng (`writeFileSync(..., "x")`), `partMs: 3_200`: bị từ chối bằng `FfmpegError`, `out.part.mp4` không tồn tại.
  - `onProgress` không bao giờ giảm, giá trị cuối bằng `totalMs`.
  - Test huỷ đang có vẫn qua.

- [ ] **Step 4: Chạy** `npx vitest run src/core/media/pool.test.ts src/core/media/render.test.ts`. Mong đợi: test mới FAIL.

- [ ] **Step 5: Cài đặt `runPool`, `encodeParallelism`, rồi `renderVideo`**

  Mỗi đoạn `k` (tên file đánh số 4 chữ số):
  - Chỉ mở chương mà `partChapters` trả về; chỉ mở video nguồn khi `original > 0`, chỉ mở nền khi `sound > 0`. Hai lớp này dùng `loopWindow`, với `-ss <seekS>` đặt trước `-f concat` (bỏ khi bằng 0).
  - Tham số ra, đã thử trên ffmpeg 6.1 và 7.0:
    ```
    -map [mix] <OUT_AAC_ARGS> -bsf:a noise=drop=lt(n\,DROP)+gte(n\,DROP+KEEP) -f adts part-0000.aac
    ```
    `DROP+KEEP` là một số đã tính sẵn. `keepFrames` là `null` thì bỏ vế `gte`.
  - Truyền qua mảng tham số, không qua shell, nên chỉ cần một dấu `\` trước dấu phẩy.

  Ghép: nối tuần tự các `part-*.aac` vào `audio.aac` bằng stream (không đọc cả file vào bộ nhớ), nối xong file nào xoá file đó. Rồi chạy:
  ```
  -f concat -safe 0 -i video.list -itsoffset -0.021333 -f aac -i audio.aac -i chapters.ffmeta
  -map 0:v -map 1:a -c copy -map_chapters 2 -map_metadata:g -1 -t <totalS> -f mp4
  ```
  `-itsoffset` bù khung mồi đầu tiên của bộ mã hoá (1024 mẫu); thiếu nó thì tiếng trễ 21 ms.

  Tiến độ: mã hoá chiếm 75% (`0.75 × tổng ms các đoạn đã xong`, mỗi đoạn kẹp trong độ dài của nó), ghép chiếm 25%. Khâu kiểm đầu ra cuối hàm giữ nguyên.

- [ ] **Step 6: Chạy lại** các test ở Step 4 và `npx vitest run src/core/library`. Mong đợi: PASS. Làm hai phép thử "phải FAIL" của Step 2 rồi trả code về như cũ.
- [ ] **Step 7: Commit** `perf(media): mã hoá tiếng của video ghép song song`

### Task 4: Đo thật và tài liệu

**Files:**
- Modify: `AGENTS.md` (mục Video ghép), `docs/ROADMAP.md` (7b), `docs/thiet-ke-he-thong.md:423`, spec giai đoạn 7 (chỗ tả "một lần ffmpeg")

- [ ] **Step 1:** `npm run check`. Mong đợi: xanh.
- [ ] **Step 2:** `npm run build:app`, rồi chạy flow video trong `scripts/e2e/flows/` theo cách `run-all.mjs` gọi. Mong đợi: xanh.
- [ ] **Step 3:** `N2A_PERF=1 npx vitest run src/core/media/render.test.ts -t perf`. Mong đợi: ≤ 300 s trên máy từ 8 luồng. Trên runner GitHub ít lõi thì chỉ ghi lại số đo và số luồng; vượt 300 s ở đó không phải lý do dừng, và không được nới ngưỡng của test. Mốc cũ: WSL 16 luồng 110,8 s, runner CI 2 lõi 732,0 s.
- [ ] **Step 4:** Cập nhật tài liệu: hai bước của `renderVideo`, lý do bỏ `fast`, lý do có `async=1`, công thức số tiến trình, số đo ở Step 3. Ghi rõ trong ROADMAP 7b rằng phần đo trên Windows thật và nghe thử vẫn chưa làm.
- [ ] **Step 5: Commit** `docs: ghi cách tạo video song song và số đo`

## Người dùng kiểm sau khi có PR (không phải việc của người thực hiện kế hoạch)

- Đo trên Windows thật khi không có job nào khác: video khoảng 20 chương, rồi video 497 chương. Mục tiêu: 4 giờ ≤ 5 phút, 39 giờ ≤ 20 phút.
- Nghe thử tại phút 10, 20, 30 (chỗ nối) và nhảy mốc chương trên VLC.

## Ngoài phạm vi

- Tạm dừng rồi chạy tiếp từ đoạn dở: các đoạn đã mã hoá cho phép làm việc này về sau, nhưng cần đổi cách `.work/video-<job>/` được dọn.
- Mã hoá bằng GPU: không giúp được, vì hình đã chép thẳng và card đồ hoạ không mã hoá AAC.
