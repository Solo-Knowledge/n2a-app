# n2a — Giai đoạn 3a: App — quản lý thư viện

Ngày: 2026-11-30
Liên quan: [Roadmap](2026-11-30-n2a-roadmap-design.md) (mục 5.1, 5.7) · Trước: [2](2026-11-30-n2a-phase-2-design.md) · Sau: [3b](2026-11-30-n2a-phase-3b-design.md)

Ký hiệu như [giai đoạn 0](2026-11-30-n2a-phase-0-design.md).

## 1. Mục đích

Làm **bằng app** mọi việc mà CLI ở giai đoạn 2 làm được với thư viện, và thấy trạng thái từng chương mà không phải gõ `status`. App dùng chung lõi `src/core/library/` với CLI, không có logic nghiệp vụ riêng.

## 2. Phạm vi

**Làm**
- Cấu trúc tiến trình của app: main, utility process cho worker, renderer.
- Chọn hoặc tạo thư viện khi mở app lần đầu.
- Màn hình thư viện, màn hình truyện, hộp thoại thêm/sửa truyện.
- Thêm chương bằng upload hoặc kéo thả nhiều file; sửa và upload lại nội dung; kéo thả đổi thứ tự.
- Trạng thái, tiến độ, lỗi và thử lại, lệch phiên bản và tạo lại.
- Hàng đợi chạy nền khi app mở; tạm dừng/tiếp tục hàng đợi.
- Phát hiện thay đổi do CLI làm.

**Không làm**
- Trình phát (giai đoạn 3b).
- Bộ cài, khay hệ thống, `PATH` (giai đoạn 3c).
- Chọn giọng bằng danh sách lấy từ dịch vụ (mục 3.4).

## 3. Thiết kế

### 3.1 Tiến trình

```
renderer (React)  ──IPC (qua preload, contextIsolation bật)──▶  main
                                                               │ đọc/ghi DB cho thao tác ngắn
                                                               ▼
                                                   utilityProcess: worker (core)
```

- **Main** mở DB và xử lý các thao tác ngắn: thêm truyện/chương, đổi thứ tự, sửa nội dung. Nó gọi đúng các hàm lõi mà CLI dùng.
- **Worker** chạy trong `utilityProcess` *(quyết định của Claude, roadmap 5.1)*. Nó lấy khoá worker như CLI (giai đoạn 2, mục 3.5) và báo tiến độ cho main qua message.
- **Renderer** không truy cập file hay DB trực tiếp. Preload chỉ mở một API có kiểu rõ ràng. `nodeIntegration` tắt.

### 3.2 Đồng bộ với CLI

- Main kiểm tra DB khoảng mỗi 3–5 giây *(quyết định của Claude)*. Có thể dùng `PRAGMA data_version` để biết DB đã đổi chưa. Khi có thay đổi do tiến trình khác (CLI thêm chương, worker CLI cập nhật tiến độ), main đẩy cập nhật xuống renderer.
- App mở mà CLI đang giữ khoá worker thì app **không** chạy worker riêng. Thanh trạng thái hiện "CLI đang chuyển thể (từ HH:MM)", tiến độ vẫn hiện được từ DB. Khi khoá được nhả hoặc hết hạn, worker của app tự lấy và chạy tiếp.
- Chương mới do CLI thêm vào tự vào hàng đợi (vì hàng đợi được suy ra từ DB).

### 3.3 Màn hình

```
┌ n2a ─────────────────────────────────────────────────────────┐
│ Thư viện                                    [+ Thêm truyện]  │
│ ┌─────┐ Tên truyện A          12/40 chương có video  ⚠ 2     │
│ │ ảnh │ Tên truyện B          40/40                          │
│ └─────┘                                                      │
├──────────────────────────────────────────────────────────────┤
│ ● Đang làm: Truyện A · Chương 13 · đoạn 7/18   [Tạm dừng]   │
└──────────────────────────────────────────────────────────────┘

┌ ← Truyện A ─────────────────────────────────── [Sửa truyện] ┐
│ [ảnh]  Giọng: HoaiMy · Tốc độ 1.0       [+ Thêm chương .txt]│
│ ≡ 1  Chương 1: Khởi đầu      ✓ xong                          │
│ ≡ 2  Chương 2: …             ⚠ video cũ hơn nội dung [Tạo lại]│
│ ≡ 3  Chương 3: …             ✗ lỗi: mất mạng…      [Thử lại] │
│ ≡ 4  Chương 4: …             ⟳ đoạn 7/18                     │
│ ≡ 5  Chương 5: …             … chờ                           │
└──────────────────────────────────────────────────────────────┘
   (kéo ≡ để đổi thứ tự · thả file .txt vào để thêm chương)
```

- **Thư viện:** mỗi truyện có ảnh, tên, số chương có video trên tổng, số chương lệch.
- **Truyện:** ảnh, giọng, tốc độ. Danh sách chương có trạng thái (giai đoạn 2, mục 3.4), tiến độ của chương đang làm, lỗi gần nhất kèm **Thử lại**, cảnh báo lệch kèm **Tạo lại**. Có nút tạo lại mọi chương lệch của truyện.
- **Thêm chương:** chọn file hoặc kéo thả một hay nhiều `.txt`. Nhiều file thì xếp theo tên file, so sánh kiểu số tự nhiên (`2.txt` đứng trước `10.txt`) *(quyết định của Claude)*. File không phải UTF-8 hoặc không có nội dung thì bị từ chối và báo rõ file nào. Các file khác vẫn được thêm.
- **Sửa chương:** mở văn bản trong một ô soạn thảo đơn giản, hoặc upload lại file. Lưu bằng `chapter update` của lõi.
- **Đổi thứ tự:** kéo thả. Có thể kéo cả bằng bàn phím (chọn chương, dùng phím di chuyển) để không bắt buộc dùng chuột.
- **Thêm/sửa truyện:** tên, URL nguồn, ảnh bìa (JPG/PNG/GIF), giọng (nam/nữ, chọn từ hai giọng tiếng Việt đã biết, hoặc nhập mã giọng), tốc độ. Đổi giọng hoặc tốc độ thì hiện cảnh báo trước: "N chương đã có video sẽ bị đánh dấu cũ".
- **Thanh trạng thái hàng đợi:** đang làm gì, **Tạm dừng/Tiếp tục**. Tạm dừng thì worker làm xong chương hiện tại rồi dừng *(quyết định của Claude)*. Lý do: nút này dùng khi edge bị chặn hoặc khi cần mạng cho việc khác.
- Mọi chữ trên UI bằng tiếng Việt. Có trạng thái rỗng (chưa có truyện, chưa có chương) với hướng dẫn một dòng.

### 3.4 Thư viện lần đầu

Chưa có cấu hình thì app hỏi chọn thư mục (tạo mới hoặc mở thư viện có sẵn), rồi ghi vào cùng file cấu hình mà CLI dùng (giai đoạn 2, mục 3.1).

### 3.5 Chạy thử trên Windows *(quyết định của Claude)*

Chưa có bộ cài, nên CI tạo một bản app Windows chưa đóng gói (thư mục hoặc zip chạy `n2a.exe`) làm artifact. Khi phát triển trong WSL, app chạy qua WSLg với một thư viện thử nằm trên ổ Linux. Việc này chỉ để phát triển; dùng thật là trên Windows.

Nếu giai đoạn 2 chọn `better-sqlite3`, bước build trên CI phải build lại nó cho Electron.

## 4. Điều kiện hoàn thành

1. Từ bản app của CLI trên Windows, người dùng tạo thư viện, thêm truyện có ảnh, kéo thả 5 file `.txt` (tên `1.txt`…`10.txt` lẫn lộn), và thấy chúng xếp đúng thứ tự số. Hàng đợi tự chạy và các chương lần lượt thành `xong`, có tiến độ `đoạn i/N`.
2. Sửa nội dung một chương thì chương đó hiện "video cũ hơn nội dung". Bấm **Tạo lại** thì chỉ chương đó được làm lại.
3. Kéo thả đổi thứ tự thì tên file trong `out/` đổi theo, không chương nào bị làm lại.
4. Với app đang mở, chạy `n2a chapter add` từ terminal: chương mới hiện trong app trong vòng khoảng 5 giây và được xếp hàng. Chạy `n2a run` trong lúc app đang chuyển thể thì CLI thoát mã 3.
5. Khi CLI đang `run` mà mở app: app hiện "CLI đang chuyển thể" và tiến độ, không chạy worker thứ hai. Khi CLI xong, app tự nhận làm tiếp.
6. Trong lúc worker chạy, UI vẫn mượt: cuộn và kéo thả không bị khựng.
7. Rút mạng trong khi chạy: chương thành lỗi, có **Thử lại**, app không bị treo hay crash. Bấm **Tạm dừng** thì hàng đợi dừng sau chương hiện tại.
8. Test tự động: test cho lớp IPC/main bằng lõi với provider `fake`, và ít nhất một test end-to-end mở app (ví dụ Playwright cho Electron) chạy trên CI Windows, đi qua luồng thêm truyện → thêm chương → thấy `xong`.

## 5. Để lại cho người xây dựng

Thư viện kéo thả, thư viện component và CSS, quản lý state ở renderer, cách định nghĩa API cho IPC, chi tiết giao diện (có thể dùng agent review UI/UX trong `factory/`).
