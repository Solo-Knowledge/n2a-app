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
