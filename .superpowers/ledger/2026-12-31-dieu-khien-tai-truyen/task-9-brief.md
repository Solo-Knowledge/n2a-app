### Task 9: E2E và tài liệu

**Files:**
- Create: `scripts/e2e/flows/source-stop.mjs`
- Modify: `scripts/e2e/lib/fixture-server.mjs`, `scripts/e2e/flows/run-all.mjs`, các flow bấm nút cũ; `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md`, `docs/ROADMAP.md`, `AGENTS.md`, `README.md` (chỗ mô tả tải truyện)

**Interfaces:**
- Consumes: giao diện (Task 8).
- Produces: máy chủ giả thêm `setLimit(o: { after: number; retryAfter: number } | null)`: sau `after` yêu cầu nữa thì mọi trang trừ `robots.txt` trả 429 kèm `Retry-After: retryAfter`; `null` để mở lại.

- [ ] **Step 1: Viết flow `source-stop`:**
  1. Lưu truyện với `setLimit({ after: 8, retryAfter: 300 })`. Chờ câu `giới hạn lượt tải · nên thử lại sau`. Không có chương `loi-tai`. Đợi 3 giây, `server.requests` không tăng.
  2. Đóng và mở lại app: vẫn dừng, `requests` không tăng.
  3. `setLimit(null)`, bấm **Tiếp tục**: tải thêm chương, không chương nào bị tải hai lần.
  4. `setDelay` lớn, bấm **Dừng**: hiện `Đã dừng`. Chọn 2 chương chưa tải, bấm **Tải nội dung**: đúng 2 chương đó có chữ, truyện vẫn dừng. Bấm **Tiếp tục**: xong.
  5. Đặt `settings.daily_check` và `checked_at` về hôm trước, `setState` thêm 2 chương, `setLimit({ after: 1, retryAfter: 300 })`, mở lại app: Thư viện hiện nút **Tiếp tục kiểm tra**. `setLimit(null)`, bấm nút: có thêm 2 chương, và số trang mục lục đọc không quá 3.
- [ ] **Step 2:** `npm run build:app && npm run build:e2e-tools && node scripts/e2e/flows/source-stop.mjs` (Linux không có màn hình thì thêm `xvfb-run -a`). Expected: mọi dòng `ok`.
- [ ] **Step 3: Sửa flow cũ** (`source-check`, `discover*`) theo nút và nhãn mới, rồi `npm run test:e2e:flows`. Expected: PASS.
- [ ] **Step 4: Tài liệu.** `nghiep-vu.md`: BR-10 (nhớ trang mục lục), BR-11 (bảng lỗi mới, ba loại dừng), BR-15 (tự kiểm thử một chương khoá), BR-19 (mỗi ngày một lần, chỉ phần cuối), và một BR mới cho Tải nội dung. `thiet-ke-he-thong.md`: `PoliteClient`, bộ lập lịch, schema 17. `ROADMAP.md`: mục này, nhật ký 2026-12-31, và proxy là việc kế tiếp. `AGENTS.md`: các dòng 6a, 6b và số schema.
- [ ] **Step 5:** `npm run check`. Expected: PASS.
- [ ] **Step 6: Commit** `test(e2e): dừng và tiếp tục việc tải; docs: quy tắc tải mới`.
