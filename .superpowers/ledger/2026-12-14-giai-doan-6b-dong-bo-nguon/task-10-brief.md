### Task 10: E2e, tài liệu

**Files:**
- Modify: `scripts/e2e/lib/fixture-server.mjs`. Thêm trạng thái thay được:
  - `setState({ lastChapter?: number, openUpTo?: number, gone?: number[], changed?: number[] })`;
  - mặc định `lastChapter = 3635`, `openUpTo = 20`.
  - Mục lục trang cuối phải sinh theo `lastChapter`/`gone`. Hiện trang cuối là `toc-last.html` tĩnh; người xây dựng sinh các mục `chapter-item` từ cấu trúc của fixture, chỉ trong máy chủ e2e.
  - Chương thuộc `changed` trả nội dung giả khác.
- Create: `scripts/e2e/flows/source-check.mjs`; thêm `"source-check"` vào `run-all.mjs`.
- Modify:
  - `docs/thiet-ke-he-thong.md`, `docs/nghiep-vu.md`, `README.md`;
  - `docs/ROADMAP.md`: đánh dấu các mục 6b, link plan.

- [ ] **Step 1: Viết flow** theo spec 4.9:
  1. Lưu truyện, chờ tải xong 20 chương.
  2. `setState({ lastChapter: 3637, openUpTo: 22, gone: [5], changed: [1, 2] })`.
  3. Bấm "Kiểm tra chương mới", chờ dòng "Đã kiểm".
  4. Kiểm:
     - `+2` chương mới;
     - chương 21–22 có văn bản;
     - chương 5 có nhãn "Không còn ở nguồn";
     - nhãn "+N mới" trên thẻ thư viện.
  5. Sửa tay chương 1 qua ngăn chương. "Đồng bộ nội dung" → "Tất cả chương" → xác nhận. Kiểm chương 1 "Khác nguồn", chương 2 có văn bản mới. Bấm "Giữ bản của tôi": nhãn mất.
  6. `server.setDelay(300)`, bấm "Kiểm tra chương mới", đóng app khi đang `Kiểm mục lục`. Mở lại: DB không có thay đổi nửa vời (đếm chương bằng trước), và lần kiểm chạy lại tới "Đã kiểm".

- [ ] **Step 2: Chạy** `npm run build:e2e-tools && npm run build:app && xvfb-run -a node scripts/e2e/flows/source-check.mjs`. Mong đợi: mọi dòng `ok`. Rồi chạy `xvfb-run -a npm run test:e2e:flows`. Mong đợi: mọi flow xanh.

- [ ] **Step 3: Tài liệu:**
  - `thiet-ke-he-thong.md`: `source-sync.ts`, `source-check.ts`, ba loại việc, schema 11, bia mộ.
  - `nghiep-vu.md`: bảng đồng bộ, mục lục tin được, tường khoá, giới hạn 50.
  - `README.md`: kiểm tra chương mới, tự kiểm, đồng bộ, "Khác nguồn", và khuyên đồng bộ trước khi sửa tay chương đã tải ở bản cũ.
  - `ROADMAP.md`: tick các mục 6b có ngày.

- [ ] **Step 4: Chạy** `npm run check` và `npm run test:network`. Mong đợi: xanh. Ghi kết quả `test:network` để đưa vào mô tả PR.

- [ ] **Step 5: Commit** `test(e2e): flow kiểm tra và đồng bộ với nguồn; tài liệu 6b`.
