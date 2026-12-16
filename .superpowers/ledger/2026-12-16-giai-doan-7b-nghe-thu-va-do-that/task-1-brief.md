### Task 1: Mã hoá tiếng nhanh gấp đôi và test hiệu năng đúng kịch bản

**Files:**
- Modify: `src/core/media/video.ts` (`renderVideo`)
- Test: `src/core/media/render.test.ts`

**Interfaces:**
- Produces: `OUT_AAC_ARGS: readonly string[]`, bằng `["-c:a", "aac", "-aac_coder", "fast", "-b:a", "160k", "-ar", "48000", "-ac", "2"]` (dựng từ `OUT_AUDIO_KBPS` và `MIX_RATE`).

- [ ] **Step 1: Viết test hỏng** trong `render.test.ts`:
  ```ts
  test("the mix is encoded with the fast AAC coder", () => {
    expect(OUT_AAC_ARGS.join(" ")).toBe("-c:a aac -aac_coder fast -b:a 160k -ar 48000 -ac 2");
  });
  ```
- [ ] **Step 2: Chạy** `npx vitest run src/core/media/render.test.ts`. Mong đợi: FAIL (`OUT_AAC_ARGS` chưa có).
- [ ] **Step 3: Thêm `OUT_AAC_ARGS`** và cho `renderVideo` dùng nó thay các cờ đang viết thẳng. Comment nêu lý do: mã hoá AAC chiếm gần hết thời gian dựng, `fast` nhanh gần gấp đôi ở cùng bitrate. Không đổi `normalizeVideo` và `normalizeSound`.
- [ ] **Step 4: Thay test `perf: one hour of 60 chapters`** bằng `perf: 4 hours, 20 chapters, 2 videos, 1 sound`:
  - vẫn `test.skipIf(!process.env.N2A_PERF)`, timeout `1_200_000`;
  - 20 chương × 720 giây: tạo một mp3 bằng `makeMedia`, nhân bản bằng `copyFileSync` (không dùng `cat`);
  - 2 video nguồn 60 giây qua `normalizeVideo`, 1 âm thanh nền 120 giây qua `normalizeSound`, âm lượng `vol`;
  - in `perf: 4h video rendered in <s> s`, và `expect(seconds).toBeLessThanOrEqual(300)`.
- [ ] **Step 5: Chạy** `npx vitest run src/core/media`, rồi `N2A_PERF=1 npx vitest run src/core/media/render.test.ts -t perf --disable-console-intercept`. Mong đợi: PASS; ghi con số vào mô tả PR.
- [ ] **Step 6: Commit** `perf(media): mã hoá tiếng video ghép bằng AAC fast, đo đúng kịch bản 4 giờ`.

---

