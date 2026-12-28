# Log vận hành cục bộ

Ngày: 2026-12-28 · Trạng thái: đã duyệt 2026-12-28, chưa làm xong · Cỡ việc: thay đổi nhỏ, mở rộng bản nháp ở nhánh `feat/log-van-hanh` (`src/main/oplog.ts`)

Mục có dấu **(đề xuất)** là lựa chọn của người viết spec, được duyệt cùng spec.

## 1. Mục đích

Khi app crash hoặc báo lỗi lúc thao tác, tác giả mở log là biết: chuyện gì xảy ra ngay trước đó, lỗi ở đâu (stack trace), trên phiên bản và máy nào. Trước mắt chỉ tác giả dùng, trên máy của mình.

`library.db` đã giữ trạng thái và lỗi của job, nhưng không có crash, stack trace, diễn biến theo thời gian hay thao tác người dùng.

## 2. Mục tiêu / Không làm / Phản mục tiêu

**Mục tiêu**
- App chết đột ngột thì các dòng ngay trước đó vẫn còn trên đĩa.
- Mọi lỗi ở tiến trình chính, tiến trình nền và giao diện đều có một dòng, kèm stack trace khi có.
- Biết người dùng đang ở màn hình nào và vừa gọi lệnh nào.
- Lần mở sau biết lần chạy trước có thoát bình thường không.

**Không làm (đợt này)**
- Gửi log đi, xem trước hay che bớt trước khi gửi, mẫu báo lỗi trên GitHub.
- Thống kê thói quen sử dụng.
- File dump của crash native: log chỉ có lý do và mã thoát.
- Màn hình xem log trong app; chỉnh mức log.

**Phản mục tiêu**
- Log chứa API key, nội dung chương hoặc tham số thô của lệnh.
- Ghi log lỗi mà làm hỏng hoặc treo app.
- Một lỗi lặp liên tục đẩy mất các dòng có ích.

## 3. Cách làm đã cân nhắc

| Cách | Được | Mất |
|---|---|---|
| **A. Ghi liên tục ra file, mở rộng từ bản nháp (đã chọn)** | Còn dấu vết khi app chết; không thêm dependency; phần lớn đã có test | Tự bảo trì `oplog.ts`; phải lọc dòng bình thường khi đọc |
| B. Thư viện `electron-log` | Có sẵn ghi file, xoay vòng, bắt lỗi | Thêm dependency; vẫn tự viết phần chọn nội dung và che key; mặc định giữ một file cũ; bộ bắt lỗi làm app chạy tiếp sau lỗi nghiêm trọng |
| C. Giữ trong bộ nhớ, ghi khi có lỗi | File gọn | App chết hẳn thì mất sạch, đúng lúc cần nhất |

Không ghi vào `library.db`: thư viện không mở được thì cũng không có log.

## 4. Thiết kế

### 4.1 File log (giữ như bản nháp)
- `<thư mục cấu hình>/logs/n2a.log` (Windows: `%APPDATA%\n2a\logs`), 2 MB × 5 file.
- Mỗi dòng: `<giờ ISO, UTC> <MỨC> <sự kiện> <JSON>`. Ghi đồng bộ. Lỗi ghi bị bỏ qua, không bao giờ ném ra ngoài.
- Chỉ tiến trình chính ghi file. Tiến trình nền và giao diện gửi về nó.
- Mở bằng **Trợ giúp > Mở thư mục log** hoặc **Cài đặt > Hỗ trợ**.

### 4.2 Nội dung

| Nguồn | Sự kiện |
|---|---|
| App | `app-start` (phiên bản, hệ điều hành), `app-quit`, `previous-run-unclean`, `library` (trạng thái, đường dẫn) |
| Thao tác | `screen` (tên màn hình, slug hoặc id job); `command`, `command-failed`, `command-cancelled` (tên lệnh, thời gian, mã lỗi) |
| Công việc | `queue.*`, `downloads.*`, `assets.*`: bắt đầu, xong, lỗi; không ghi từng bước tiến độ |
| Lỗi | `ui-error`, `main-uncaught`, `main-unhandled-rejection`, `worker-failed`, `renderer-gone`, `child-gone`, `background` |

- Được ghi: tên truyện, slug, id chương, đường dẫn, thông báo lỗi. `queue.video-started` thêm tên truyện **(đề xuất)**.
- Không ghi: API key, tham số lệnh, nội dung chương. Key đã lưu, `user:pass@` và `Bearer` bị che; thư mục cá nhân thành `~`; mỗi trường tối đa 4000 ký tự.
- Giới hạn đã biết: nếu gateway trả lại nội dung yêu cầu trong thông báo lỗi, một đoạn văn bản có thể lọt vào log. Chấp nhận khi log chỉ ở máy tác giả; phải xử lý trước khi làm phần gửi log.

### 4.3 Lỗi giao diện (phần mới)
- Giao diện báo về qua hai lệnh mới, `logScreen` và `logUiError`. Tiến trình chính kiểm tra kiểu, chỉ nhận các trường đã biết và cắt độ dài. Hai lệnh này không sinh dòng `command` và không phát `changed`.
- `logScreen` gọi mỗi khi đổi màn hình, kể cả màn thiết lập ban đầu.
- `logUiError` nhận lỗi từ `window` (`error`, `unhandledrejection`) và từ lỗi khi vẽ màn hình, kèm component stack nếu có. Dòng log kèm màn hình gần nhất.
- **Màn "Có lỗi":** một error boundary bọc toàn app. Thay cho cửa sổ trống, người dùng thấy:

```
        Giao diện gặp lỗi
  Hàng chờ vẫn chạy ở nền. Lỗi đã được ghi vào log.
        [Tải lại]   [Mở thư mục log]
```

  "Tải lại" nạp lại trang giao diện; tiến trình nền không bị dừng.
- Chống tràn: tối đa 20 dòng `ui-error` mỗi phút; phần vượt được đếm và ghi thành một dòng `ui-error-suppressed` **(đề xuất)**.
- Kiểm tra nhập liệu chỉ hiện ở giao diện (ví dụ "Tốc độ phải là số") không được ghi **(đề xuất)**: đó không phải lỗi của app.

### 4.4 Nhận ra lần chạy trước bị chết (đề xuất)
Khi mở app, nếu dòng cuối của `n2a.log` không phải `app-quit` thì ghi `WARN previous-run-unclean` kèm giờ của dòng cuối đó. Mất điện hoặc bị tắt từ Task Manager cũng ra dòng này: nó chỉ nói "không thoát bình thường", không khẳng định là crash.

### 4.5 Không đổi
Cách app phản ứng với lỗi nghiêm trọng ở tiến trình chính và tiến trình nền, quy tắc dừng hàng chờ sau 3 lần lỗi, `library.db`.

## 5. Kiểm chứng
- Unit: `oplog` (xoay vòng, che key, không ném lỗi, nhận ra lần chạy trước), hai lệnh mới (kiểm tra đầu vào, giới hạn 20 dòng/phút), chuyển sự kiện thành dòng log.
- E2e với Electron thật:
  - lỗi giao diện tạo `ui-error` kèm màn hình; lỗi khi vẽ hiện màn "Có lỗi" và "Tải lại" dùng được;
  - thoát bình thường có `app-quit`, lần mở sau không có `previous-run-unclean`; giết tiến trình thì lần mở sau có;
  - worker lỗi có stack trace (đã có trong `worker-fail.mjs`).
- `npm run check` và toàn bộ e2e hiện có.
- Tay, trên Windows thật: mở thư mục log từ menu và từ Cài đặt.

## 6. Để người làm quyết định
Cách gây lỗi vẽ trong e2e (không được để lại lối vào trong bản đóng gói), tên file và chỗ đặt error boundary, cách chia test.
