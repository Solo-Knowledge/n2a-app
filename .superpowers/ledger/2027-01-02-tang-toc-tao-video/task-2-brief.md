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

