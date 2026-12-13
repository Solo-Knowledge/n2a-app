### Task 8: E2e, smoke, tài liệu, ROADMAP

**Files:**
- Modify: `scripts/smoke.mjs`, `scripts/e2e/app.mjs`, `scripts/e2e/packaged.mjs`, `scripts/e2e/installer-windows.mjs`, `scripts/e2e/flows/cache.mjs`, `scripts/e2e/flows/story-dialog.mjs` (bỏ bước nền), `scripts/e2e/lib/lib-tools.ts`
- Create: `scripts/e2e/flows/range-job.mjs` (đăng ký trong `flows/run-all.mjs`)
- Modify: `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md` (schema 9, `BASE_VERSION`, `LibraryTooOld`, `encodeAudio`; bảng phụ thuộc ffmpeg bỏ `libx264`), `README.md`, `AGENTS.md`, `docs/ROADMAP.md` (giai đoạn 5 `[x]` kèm ngày, dòng "Spec / plan" gắn link spec và plan này, bảng "Đang ở đâu" → giai đoạn 6)

- [ ] **Step 1:** Flow `range-job.mjs`: thêm 4 chương qua `lib-tools`, render chương 2 trước, mở màn hình truyện, nhập 1 và 4, nút hiện "Tạo audio (3 chương) (bỏ qua 1 đã có)", bấm, chờ cả 4 chương "Có audio"; rồi click ô chương 1, shift+click ô chương 3 → nút "Tạo job từ chương đã chọn (3)".
- [ ] **Step 2:** Đổi `co-video` → `co-audio`, `.mp4` → `.mp3` trong các script còn lại; `installer-windows.mjs` dòng in kết quả ghi `co-audio` và kiểm file `.mp3` + `.srt` trong `out\`.
- [ ] **Step 3:** Run `N2A_OUT_DIR=$(mktemp -d) npm run check` → PASS.
- [ ] **Step 4:** Run `export N2A_OUT_DIR=dist-e2e && npm run build:app && npm run build:e2e-tools && xvfb-run -a npm run test:e2e:app && xvfb-run -a npm run test:e2e:flows`, rồi `unset N2A_OUT_DIR && npm run build:app && npm run build:e2e-tools && xvfb-run -a npm run test:e2e:packaged` → OK, có dòng `ok` của flow khoảng chương.
- [ ] **Step 5:** Sửa tài liệu theo Files; run `rg -n "video_|bg_hash|bg_file|backgroundFromThumbnail|encodeVideo|co-video|chua-co-video" src scripts` → không kết quả (điều kiện 8 của spec); `npx vitest run src/boundaries` → PASS.
- [ ] **Step 6:** Commit `test(e2e)+docs: audio theo chương, flow khoảng chương; ROADMAP đánh dấu giai đoạn 5`.
- [ ] **Step 7:** Đối chiếu điều kiện hoàn thành 1–8 của spec (mục 5). Điều kiện 1 (CI Windows, `Installer`) kiểm sau khi push lên PR.
