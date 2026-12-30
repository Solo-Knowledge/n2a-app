### Task 6: E2e, đo, tài liệu

**Files:**
- Create: `scripts/e2e/flows/proposals.mjs`
- Modify: `scripts/e2e/flows/run-all.mjs`, `README.md`, `AGENTS.md`, `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md`, `docs/ROADMAP.md`

- [ ] **Step 1: Flow `proposals.mjs`** với provider giả, theo mẫu `text-config.mjs`. Truyện 5 chương, mỗi chương có "Arthur" và "Merlin" ở hai câu khác nhau, "HP", và dòng "Mời bạn ghé đọc". Kiểm lần lượt:
  1. "Tìm đề xuất" → câu hỏi ghi đúng số cụm và "1 lượt gọi"; đồng ý.
  2. Bốn mục; "HP" không được chọn sẵn và ghi "AI không chắc".
  3. Sửa "Arthur" thành "Ác-thơ", bỏ chọn "Merlin", bấm "Thêm 2 quy tắc". Còn "Merlin" và "HP".
  4. Tab "Quy tắc" có hai quy tắc ở "Riêng truyện này".
  5. Tạo audio chương 1: `.srt` có "Ác-thơ", có "Merlin", không có "Mời bạn ghé đọc".
  6. Đóng, mở lại: "Merlin" và "HP" còn chờ. "Tìm đề xuất" lần nữa: "Không tìm thấy cụm nào cần xét."
  7. Bỏ qua "HP" → rời danh sách, không hỏi lại khi tìm tiếp.
  8. File trong `text/` không đổi byte nào; không có lỗi console.
  Có `N2A_SHOT` thì chụp tab ở cỡ mặc định và cỡ nhỏ nhất; xem ảnh và sửa nếu tràn.
- [ ] **Step 2: Đo `findCandidates`** trên truyện 3.649 chương, mỗi chương khoảng 11.000 ký tự giả như lần đo 8.4: thời gian, khoảng chặn vòng lặp sự kiện dài nhất, bộ nhớ tăng thêm. Chặn quá 50 ms hoặc lâu quá 30 giây thì tối ưu trước khi đi tiếp. Script đo không commit.
- [ ] **Step 3: Tài liệu.** ROADMAP: 8.3 thành "Xong phần code", còn mở: thử với model thật trên truyện thật, xem giao diện trên Windows; thêm dòng log có số đo; thêm link spec. `AGENTS.md`: một mục cho phần này (schema 16, `findCandidates` → `reviewCandidates` → `addProposals`, vì sao AI chỉ trả lời theo số, `openText`, không ghi cụm từ vào log, provider giả nhận `PROPOSAL_MARK`). README, `nghiep-vu.md`, `thiet-ke-he-thong.md`: cách dùng, dữ liệu gửi đi, phụ đề đổi theo.
- [ ] **Step 4: Gộp `origin/main` nếu có commit mới, gỡ xung đột.**
- [ ] **Step 5: Kiểm toàn bộ:** `npm run check`, `xvfb-run -a npm run test:e2e:app`, `xvfb-run -a npm run test:e2e:flows`. Tất cả PASS.
- [ ] **Step 6: Commit** `test(e2e): luồng AI đề xuất quy tắc, cập nhật tài liệu`
