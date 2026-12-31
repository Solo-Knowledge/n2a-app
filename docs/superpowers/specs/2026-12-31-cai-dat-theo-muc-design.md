# Cài đặt: xem tất cả hoặc từng mục

Trạng thái: đã duyệt 2026-12-31.

**Vì sao.** Màn Cài đặt luôn hiện mọi mục; bấm một mục ở cột trái chỉ cuộn tới đó, nên các mục khác vẫn xen vào.

**Hành vi**

- Cột trái có mục đầu "Tất cả cài đặt": hiện đủ các mục, cuộn để xem. Mở Cài đặt từ menu thì vào mục này. Mục được đánh dấu không đổi theo vị trí cuộn.
- Chọn một mục khác: chỉ hiện mục đó, trang về đầu. Mục dài thì cuộn trong trang.
- Mở từ nơi khác (nút "Mở Cài đặt" của truyện): vào thẳng mục được yêu cầu.
- Nội dung của từng mục không đổi. Lựa chọn không được lưu giữa các lần mở.

**Cách làm đã cân nhắc**

1. Ẩn các mục không chọn (`hidden`), không gỡ khỏi trang. **Đã chọn**: chữ đang gõ dở còn nguyên khi chuyển mục, sửa ít.
2. Chỉ dựng mục đang chọn: mất chữ gõ dở và phải tải lại dữ liệu của mục.
3. Tách mỗi mục thành một màn: sửa nhiều, không được thêm gì.

**Kiểm.** `scripts/e2e/flows/text-config.mjs` (lọc mục, giữ chữ gõ dở, mở thẳng một mục), `flows/update.mjs`, `scripts/e2e/app.mjs`.
