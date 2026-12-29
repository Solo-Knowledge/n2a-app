### Task 5: E2e, đo thời gian quét và tài liệu

**Files:**
- Create: `scripts/e2e/lib/truyenhh-server.mjs`, `scripts/e2e/flows/clean.mjs`
- Modify: `scripts/e2e/flows/discover-truyenhh.mjs`, `scripts/e2e/flows/run-all.mjs`, `AGENTS.md`, `README.md`, `docs/ROADMAP.md`, `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md`

- [ ] **Step 1: Tách server giả** của `discover-truyenhh.mjs` thành `startTruyenhhServer({ chapterHtml })`, `chapterHtml(n, html)` cho phép sửa trang chương. Chạy lại flow cũ, vẫn qua.

- [ ] **Step 2: Viết `clean.mjs`** và thêm `"clean"` vào `run-all.mjs`

Server chèn vào thân chương 1: `Đoạn giả A. Nguồn: http://truyenfull.vn`, `Tiếng th* d*c vang lên.`, `Đoạn giả nh*c nh*i thôi.` Các bước và điều phải kiểm:
1. Lưu truyện, chờ đủ 10 chương. Nút `Làm sạch` hiện số `1`.
2. Tạo audio chương 1: xong dù còn chỗ chưa duyệt. File `.srt` có `thở dốc`, không có `truyenfull`, còn `nh*c nh*i`. File văn bản gốc còn `truyenfull`.
3. Mở `Làm sạch`, sửa thành `nhức nhối` với phạm vi `Cả truyện`. Danh sách trống, hiện `1 chương có audio cũ khác bản đọc mới`.
4. Bấm `Tạo lại audio`, chờ xong: `.srt` có `nhức nhối`, chương là `co-audio`.
5. Tab Quy tắc có `nhức nhối`. Xoá nó: chương thành `lech`, nút lại hiện `1`.
6. Mở màn hình so sánh của chương 1: bên trái có `truyenfull`, bên phải không. Không có lỗi trong console.

Run: `npm run build:app && npm run build:e2e-tools && xvfb-run -a node scripts/e2e/flows/clean.mjs`
Expected: `clean OK`.

- [ ] **Step 3: Đo quét truyện lớn**

Script tạm, không commit: thư viện 3.649 chương, mỗi chương khoảng 11.000 ký tự giả, đo `scanStale` lần đầu và lần hai (không còn gì để quét), cùng khoảng chặn vòng lặp sự kiện dài nhất. Ghi số đo và cấu hình máy vào mục đợt 1 trong `docs/ROADMAP.md`. Khoảng chặn vượt 100 ms thì sửa `scanStale` để nhường thường xuyên hơn.

- [ ] **Step 4: Cập nhật tài liệu**

- `AGENTS.md`: một mục "Text rules" gồm schema 14, thứ tự áp dụng, ý nghĩa `rules_hash` và `scan_key`, phải tăng `BUILTIN_RULES_VERSION` khi đổi bảng có sẵn, và nguyên tắc file văn bản gốc không bao giờ bị sửa. Cập nhật câu "Schema 13" ở mục bản đọc nếu cần.
- `README.md`: cách dùng nút Làm sạch và việc audio cũ có thể thành "lệch" sau khi nâng cấp.
- `docs/ROADMAP.md`: đợt 1 đã xong; đợt 2 (cắt lặng theo provider) và đợt 3 (AI đề xuất) còn mở; thêm spec vào danh sách.
- `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md`: luồng làm sạch và các module mới.

- [ ] **Step 5: Kiểm toàn bộ rồi commit**

Run: `npm run check && xvfb-run -a npm run test:e2e:app && xvfb-run -a npm run test:e2e:flows`
Expected: tất cả PASS.

```bash
git add -A && git commit -m "test(e2e): luồng làm sạch văn bản, cập nhật tài liệu"
```
