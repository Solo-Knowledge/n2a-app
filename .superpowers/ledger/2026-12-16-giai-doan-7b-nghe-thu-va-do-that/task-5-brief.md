### Task 5: Tài liệu

**Files:**
- Modify: `docs/ROADMAP.md`, `AGENTS.md`, `docs/thiet-ke-he-thong.md`

- [ ] **Step 1: ROADMAP.**
  - 6b và 7a: "✅ Xong" kèm PR #20 (2026-12-15) và PR #21 (2026-12-16); sửa bảng "Đang ở đâu", ngày cập nhật, dòng `test:network` vẫn để mở.
  - 7b: đánh dấu "Nghe thử 30 giây"; thêm và đánh dấu dòng tăng tốc kèm số đo của Task 1. Hai dòng kiểm trên Windows và VLC/MPC-HC **để mở**. Trạng thái 7b: "Làm xong phần code, chờ kiểm trên Windows".
  - Thêm một dòng vào nhật ký định hướng.
- [ ] **Step 2: AGENTS.md và `thiet-ke-he-thong.md`** (mục 11): `previewMix`, `renderMixPreview`, `OUT_AAC_ARGS` và lý do, `.work/preview-<uuid>/`. Bỏ câu "Phase 7b … is not done".
- [ ] **Step 3: Xoá plan 6b và 7a** (`git rm`), theo quy ước "plan đã chạy xong được xoá", và sửa các link trỏ tới chúng trong ROADMAP và `thiet-ke-he-thong.md` thành "plan đã xoá sau PR #20/#21 (xem lịch sử git)". Kiểm: `grep -rn 'giai-doan-6b-dong-bo-nguon.md\|giai-doan-7a-video-ghep.md' docs AGENTS.md README.md` chỉ còn khớp trong chính plan này.
- [ ] **Step 4: Chạy** `npm run check`. Mong đợi: xanh.
- [ ] **Step 5: Commit** `docs(7b): cập nhật roadmap và tài liệu`.

---

## Nghiệm thu tay trên Windows (người dùng làm, không phải task của agent)

Làm với bộ cài từ artifact của workflow `Installer` trên PR 7b. Giai đoạn 7 chỉ đóng khi cả bốn mục đạt.

- [ ] **Tốc độ:** hàng chờ trống, tạo video khoảng 4 giờ (20 chương, 2 video nguồn, 1 âm thanh nền), bấm giờ từ lúc job chạy tới lúc xong. Đạt khi ≤ 5 phút. Ghi thời gian và CPU vào ROADMAP.
- [ ] **VLC và MPC-HC:** tên mốc chương hiện đúng, nhảy mốc đúng chỗ, tua tới giữa và cuối video mượt, phụ đề khớp ở chương cuối.
- [ ] **Tai nghe:** không có tiếng nổ hay khoảng hụt ở chỗ nối chương, chỗ nối hai video nguồn và chỗ âm thanh nền quay vòng. Chất lượng giọng với AAC `fast` chấp nhận được.
- [ ] **Nghe thử:** âm lượng nghe thử giống video thật.

Nếu tốc độ không đạt: bước tiếp theo là chia phần tiếng thành nhiều đoạn mã hoá song song rồi ghép. Việc đó cần plan riêng, không làm trước khi có số đo.

## Ngoài phạm vi

- Race ghi đè bản sửa tay khi đồng bộ (6b, `applySyncedText`) và `npm run test:network`: khác hệ con, làm riêng.
- Các finding nhỏ còn lại của PR #21 không nằm trong hộp "Tạo video".
