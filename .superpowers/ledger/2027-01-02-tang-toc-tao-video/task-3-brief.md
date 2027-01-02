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

