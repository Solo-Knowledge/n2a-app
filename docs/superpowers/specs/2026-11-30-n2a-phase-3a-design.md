# n2a — Giai đoạn 3a: App — quản lý thư viện

Ngày: 2026-11-30
Liên quan: [Roadmap](2026-11-30-n2a-roadmap-design.md) (mục 5.1, 5.7) · Trước: [2](2026-11-30-n2a-phase-2-design.md) · Sau: [3b](2026-11-30-n2a-phase-3b-design.md)

Ký hiệu như [giai đoạn 2](2026-11-30-n2a-phase-2-design.md).

## 1. Mục đích

Làm **bằng app** mọi việc mà CLI ở giai đoạn 2 làm được với thư viện, và thấy trạng thái từng chương, từng job mà không phải gõ `status`. App dùng chung lõi `src/core/library/` với CLI, không có logic nghiệp vụ riêng.

## 2. Phạm vi

**Làm**
- Cấu trúc tiến trình của app: main, utility process cho worker, renderer.
- Chọn, tạo hoặc đổi thư viện; xử lý khi không tìm thấy thư viện.
- Màn hình thư viện, màn hình truyện, màn hình job, màn hình cài đặt; hộp thoại thêm/sửa truyện.
- CRUD truyện và chương: thêm chương bằng upload hoặc kéo thả nhiều file; sửa nội dung, sửa tiêu đề; kéo thả đổi thứ tự; xoá chương, xoá truyện.
- Tạo và quản lý job; trạng thái video, lệch phiên bản, tiến độ, lỗi.
- Hàng chờ chạy nền khi app mở; tạm dừng/tiếp tục.
- Phát hiện thay đổi do CLI làm.

**Không làm**
- Trình phát (giai đoạn 3b).
- Bộ cài, khay hệ thống, `PATH` (giai đoạn 3c).
- Chọn giọng từ danh sách đầy đủ lấy từ dịch vụ (mục 3.3, "Thêm/sửa truyện"). Mã giọng gõ tay vẫn được kiểm tra với danh sách đó (giai đoạn 2, mục 3.3).

## 3. Thiết kế

### 3.1 Tiến trình

```
renderer (React)  ──IPC (qua preload, contextIsolation bật)──▶  main
                                                               │ đọc/ghi DB cho thao tác ngắn
                                                               ▼
                                                   utilityProcess: worker (core)
```

- **Main** mở DB và xử lý các thao tác ngắn: thêm/sửa/xoá truyện và chương, đổi thứ tự, tạo và điều khiển job, tạm dừng/tiếp tục. Nó chỉ gọi các thao tác của API chung trong `core/library` (giai đoạn 2, mục 3.0), giống CLI. Handler IPC chỉ làm phần vỏ: kiểm tra đầu vào, gọi thao tác, đổi lỗi có mã thành thông báo tiếng Việt. Không có quy tắc nghiệp vụ nào nằm trong main.
- **Worker** chạy trong `utilityProcess` *(quyết định của Claude, roadmap 5.1)*. Nó gọi `runQueue` như CLI `run`, lấy khoá worker như CLI (giai đoạn 2, mục 3.7), và chuyển nguyên các sự kiện tiến độ của `runQueue` cho main qua message.
- **Renderer** không truy cập file hay DB trực tiếp. Preload chỉ mở một API có kiểu rõ ràng. `nodeIntegration` tắt.

### 3.2 Đồng bộ với CLI và khoá worker

- Main kiểm tra DB khoảng mỗi 3–5 giây *(quyết định của Claude)*. Có thể dùng `PRAGMA data_version` để biết DB đã đổi chưa. Khi có thay đổi do tiến trình khác (CLI thêm chương, tạo job, worker CLI cập nhật tiến độ), main đẩy cập nhật xuống renderer.
- **Khi nào app chạy worker** *(người dùng đồng ý)*: ở mỗi lần kiểm tra, nếu có job đang chờ, hàng chờ không tạm dừng và khoá worker đang trống, thì app khởi động worker. Worker chỉ giữ khoá khi đang chạy job, và nhả khoá khi hàng chờ rỗng hoặc bị tạm dừng (giai đoạn 2, mục 3.7). Nhờ vậy, app mở mà đang rảnh thì `n2a run` của CLI vẫn chạy được.
- CLI đang giữ khoá thì app **không** chạy worker riêng. Thanh trạng thái hiện "CLI đang chuyển thể (từ HH:MM)", tiến độ vẫn hiện được từ DB. Khi CLI xong hoặc khoá được nhả, app tự nhận làm tiếp nếu còn job.
- Chương mới do CLI thêm vào hiện trong app và vào job tự động như khi thêm bằng app.
- Khi app mở và khi worker bắt đầu một lượt, lõi thử lại các việc đổi tên và xoá file còn treo (giai đoạn 2, mục 3.8).

### 3.3 Màn hình

```
┌ n2a ─────────────── [Thư viện] [Job] [Cài đặt] ─────────────────┐
│ Thư viện                [Convert chương chưa có video] [+ Truyện]│
│ ┌─────┐ Tên truyện A          12/40 chương có video  ⚠ 2         │
│ │ ảnh │ Tên truyện B          40/40                              │
│ └─────┘                                                          │
├──────────────────────────────────────────────────────────────────┤
│ ● Job #12 · Truyện A · Chương 13 · đoạn 7/18        [Tạm dừng]   │
└──────────────────────────────────────────────────────────────────┘

┌ ← Truyện A ───────────────────────────────── [Sửa truyện] [Xoá] ┐
│ [thumbnail]  Giọng: HoaiMy (mặc định) · Tốc độ 1.0               │
│ [Convert chương chưa có video]  [Tạo job từ chương đã chọn]      │
│ [+ Thêm chương .txt]                                             │
│ ☐ ≡ 1  Chương 1: Khởi đầu   ✓ có video                           │
│ ☐ ≡ 2  Chương 2: …          ⚠ lệch: nội dung          [Tạo lại]  │
│ ☐ ≡ 3  Chương 3: …          ✗ lỗi ở job #12: mất mạng…           │
│ ☐ ≡ 4  Chương 4: …          ⟳ job #12 · đoạn 7/18                │
│ ☐ ≡ 5  Chương 5: …          … chờ ở job #12                      │
│ ☐ ≡ 6  Chương 6: …          ⚠ mất file video          [Tạo lại]  │
└──────────────────────────────────────────────────────────────────┘
   (kéo ≡ để đổi thứ tự · thả file .txt vào để thêm chương)
```

**Thư viện:** mỗi truyện có thumbnail, tên, số chương có video trên tổng, số chương lệch. Có nút tạo job "Convert các chương chưa có video" cho cả thư viện.

**Truyện:**
- Thumbnail, giọng, tốc độ (ghi rõ "mặc định" khi truyện kế thừa).
- Danh sách chương. Trạng thái của mỗi chương có hai phần *(người dùng đồng ý)*:
  - **trạng thái video**: chưa có video / có video / lệch (kèm lý do: nội dung, giọng/tốc độ, nền) / mất file; thiếu phụ đề thì có ghi chú;
  - **trạng thái trong job gần nhất** nếu có: chờ ở job #N / đang làm `đoạn i/N` / lỗi ở job #N kèm lỗi gần nhất. Bấm vào thì mở job đó.
- **Tạo lại** trên chương lệch hoặc mất file thì tạo một job chỉ chứa chương đó.
- Chọn nhiều chương bằng ô đánh dấu, rồi **Tạo job từ chương đã chọn**. Có nút **Convert các chương chưa có video** của truyện. Chương đã nằm trong job chưa xong bị bỏ qua, và app báo rõ chương nào, job nào (giai đoạn 2, mục 3.6).

**Thêm chương:** chọn file hoặc kéo thả một hay nhiều `.txt`. Nhiều file thì xếp theo tên file, so sánh kiểu số tự nhiên (`2.txt` đứng trước `10.txt`) *(quyết định của Claude)*. File không phải UTF-8 hoặc không có nội dung thì bị từ chối và báo rõ file nào. Các file khác vẫn được thêm. Chương mới vào job tự động nếu thiết lập đang bật.

**Sửa chương:**
- Sửa nội dung: mở văn bản trong một ô soạn thảo đơn giản, hoặc upload lại file. Lưu bằng thao tác cập nhật chương của lõi.
- Sửa tiêu đề: chỉ đổi tên file, không làm lệch.
- **Xoá chương**: hỏi xác nhận, nói rõ video của chương sẽ bị xoá. Xoá hẳn.

**Đổi thứ tự:** kéo thả. Có thể kéo cả bằng bàn phím (chọn chương, dùng phím di chuyển) để không bắt buộc dùng chuột.

**Thêm/sửa truyện:**
- Tên, URL nguồn, slug (chỉ khi thêm; để trống thì tự tạo).
- **Thumbnail** và **nền video** (JPG/PNG/GIF) là hai ô riêng. Khi thêm truyện: không chọn thumbnail thì app báo sẽ tự tạo ảnh tên truyện; không chọn nền thì nền là bản sao của thumbnail. Khi sửa truyện có nút **Dùng thumbnail làm nền video** (giai đoạn 2, mục 3.3).
- Giọng: theo mặc định, hoặc chọn một trong hai giọng tiếng Việt đã biết (nam/nữ), hoặc nhập mã giọng. Tốc độ: theo mặc định, hoặc đặt riêng.
- Thay đổi làm video lệch (giọng, tốc độ, nền) thì hiện cảnh báo trước: "N chương đã có video sẽ bị đánh dấu cũ".
- **Xoá truyện**: hỏi xác nhận, ghi rõ số chương và số video sẽ bị xoá.

**Job:**
- Danh sách job: số job, nguồn tạo (tay hoặc tự động), trạng thái, số chương xong/lỗi/tổng, thời gian.
- Mở một job ra thì thấy từng chương: truyện, tiêu đề, trạng thái, tiến độ `đoạn i/N`, thông báo lỗi.
- Nút: **Chạy lại job**, **Chạy lại chương**, **Tạo job từ chương lỗi**, **Đưa lên đầu**, **Huỷ**, **Xoá** (theo giai đoạn 2, mục 3.6).

**Cài đặt:**
- Thiết lập mặc định: giọng, tốc độ. Đổi thì cảnh báo trước "N chương ở M truyện sẽ bị đánh dấu cũ".
- Bật/tắt job tự động cho chương mới.
- Thư viện đang mở và nút **Đổi thư viện** (mục 3.4).
- **Dọn cache**: hiện dung lượng sẽ giải phóng, rồi gọi thao tác dọn cache của lõi.

**Thanh trạng thái hàng chờ:** đang làm gì (job, truyện, chương, đoạn), **Tạm dừng/Tiếp tục**. Tạm dừng thì dừng **ngay**; chương đang làm trở về chờ và không mất phần đã đọc *(người dùng đồng ý)*. Hàng chờ bị dừng vì edge thì thanh trạng thái hiện rõ: "Hàng chờ đã dừng vì không gửi được tới dịch vụ đọc. Kiểm tra mạng rồi bấm Tiếp tục." Trạng thái tạm dừng được nhớ khi mở lại app.

Mọi chữ trên UI bằng tiếng Việt. Có trạng thái rỗng (chưa có truyện, chưa có chương, chưa có job) với hướng dẫn một dòng.

### 3.4 Chọn và đổi thư viện

- Chưa có cấu hình thì app hỏi chọn thư mục (tạo mới hoặc mở thư viện có sẵn), rồi ghi vào cùng file cấu hình mà CLI dùng (giai đoạn 2, mục 3.1).
- **Đổi thư viện** trong Cài đặt: dừng worker sạch như khi tạm dừng, đóng DB, rồi mở thư viện mới và ghi vào file cấu hình.
- **Không tìm thấy thư viện** (ví dụ ổ đã rút) khi mở app: hiện màn hình "Không tìm thấy thư viện ở …" với hai nút **Thử lại** và **Chọn thư viện khác**. App không crash *(người dùng đồng ý)*.
- **Thư viện mới hơn app** (giai đoạn 2, mục 3.1): hiện "Thư viện được tạo bởi phiên bản n2a mới hơn, hãy cập nhật" và nút chọn thư viện khác. Không ghi gì vào DB.

### 3.5 Chạy thử trên Windows *(quyết định của Claude)*

Chưa có bộ cài, nên CI tạo một bản app Windows chưa đóng gói (thư mục hoặc zip chạy `n2a.exe`) làm artifact. Khi phát triển trong WSL, app chạy qua WSLg với một thư viện thử nằm trên ổ Linux. Việc này chỉ để phát triển; dùng thật là trên Windows.

Nếu giai đoạn 2 chọn `better-sqlite3`, bước build trên CI phải build lại nó cho Electron.

## 4. Điều kiện hoàn thành

1. Từ bản app Windows chưa đóng gói do CI tạo, người dùng tạo thư viện, thêm truyện có thumbnail, kéo thả 5 file `.txt` có tên lẫn lộn (`1.txt`, `2.txt`, `3.txt`, `10.txt`, `11.txt`), và thấy chúng xếp đúng thứ tự số. Job tự động tự chạy, các chương lần lượt có video, có tiến độ `đoạn i/N`.
2. Sửa nội dung một chương thì chương đó hiện lệch, lý do nội dung. Bấm **Tạo lại** thì một job mới chỉ chứa chương đó được tạo, và chỉ chương đó được làm lại.
3. Chọn 2 chương rồi **Tạo job từ chương đã chọn**: màn hình Job hiện job mới với đúng 2 chương. Tạo thêm job chứa một trong hai chương đó khi job đầu chưa xong thì app báo chương bị bỏ qua.
4. Kéo thả đổi thứ tự thì tên file trong `out/` đổi theo, không chương nào bị làm lại. Xoá một chương thì file của nó biến mất và các chương sau dồn vị trí. Xoá truyện thì truyện biến mất khỏi thư viện, thư mục của truyện bị xoá.
5. Thêm truyện không có ảnh thì truyện có thumbnail tên truyện. Đổi thumbnail của truyện đã có video thì không chương nào lệch; đổi nền thì các chương có video báo lệch, có cảnh báo trước.
6. Với app đang mở, chạy `n2a chapter add` từ terminal: chương mới hiện trong app trong vòng khoảng 5 giây và vào job tự động. Chạy `n2a run` trong lúc app đang chuyển thể thì CLI thoát mã 3. Khi app mở mà hàng chờ rỗng, `n2a run` chạy được.
7. Khi CLI đang `run` mà mở app: app hiện "CLI đang chuyển thể" và tiến độ, không chạy worker thứ hai. Khi CLI xong mà còn job, app tự nhận làm tiếp.
8. Trong lúc worker chạy, UI vẫn mượt: cuộn và kéo thả không bị khựng.
9. Rút mạng trong khi chạy: hàng chờ dừng với thông báo vì edge, chương đang làm trở về chờ, app không treo hay crash. Cắm mạng lại, bấm **Tiếp tục** thì làm tiếp từ cache. Bấm **Tạm dừng** thì hàng chờ dừng ngay; tắt mở lại app thì vẫn đang tạm dừng.
10. Đổi thư viện trong Cài đặt rồi đổi lại: dữ liệu hai thư viện không lẫn. Mở app khi thư mục thư viện không còn thì thấy màn hình "Không tìm thấy thư viện".
11. Test tự động: test cho lớp IPC/main bằng lõi với provider `fake`, và ít nhất một test end-to-end mở app (ví dụ Playwright cho Electron) chạy trên CI Windows, đi qua luồng thêm truyện → thêm chương → thấy chương có video.

## 5. Để lại cho người xây dựng

Thư viện kéo thả, thư viện component và CSS, quản lý state ở renderer, cách định nghĩa API cho IPC, chi tiết giao diện (có thể dùng agent review UI/UX trong `factory/`).
