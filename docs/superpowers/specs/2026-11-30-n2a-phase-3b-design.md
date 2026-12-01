# n2a — Giai đoạn 3b: App — trình phát

> **Đã bị thay thế** bởi [2026-12-01-bo-trinh-phat-design.md](2026-12-01-bo-trinh-phat-design.md): trình phát trong app đã được gỡ bỏ.

Ngày: 2026-11-30
Liên quan: [Roadmap](2026-11-30-n2a-roadmap-design.md) (mục 5.7) · Trước: [3a](2026-11-30-n2a-phase-3a-design.md) · Sau: [3c](2026-11-30-n2a-phase-3c-design.md)

Ký hiệu như [giai đoạn 2](2026-11-30-n2a-phase-2-design.md).

## 1. Mục đích

Nghe truyện hằng ngày **ngay trong app**: bấm nghe một chương, tự sang chương kế, và lần sau mở lại thì nghe tiếp đúng chỗ dở. File vẫn mở được bằng VLC/mpv như trước. Trình phát chỉ là một cách nghe tiện hơn.

## 2. Phạm vi

**Làm**
- Trình phát video trong app, có phụ đề.
- Tự sang chương kế.
- Nhớ vị trí nghe theo từng truyện, lưu trong `library.db`.
- Phím media của Windows (phát/dừng, bài kế, bài trước).

**Không làm** *(quyết định của Claude, để giữ gọn; thêm sau nếu cần)*
- Đổi tốc độ phát. Tốc độ đọc đã chỉnh theo truyện ở bước TTS.
- Hẹn giờ tắt, danh sách phát trộn nhiều truyện, đánh dấu (bookmark).
- Đánh dấu chương đã nghe *(người dùng đồng ý)*. Vị trí nghe dở của mỗi truyện đã đủ để nghe tiếp.
- Nghe khi đã thu nhỏ xuống khay (khay ở giai đoạn 3c; khi đó trình phát phải tiếp tục kêu).

## 3. Thiết kế

### 3.1 Phục vụ file cho trình phát

- Renderer không đọc file trực tiếp. Main đăng ký một protocol riêng để phục vụ video và phụ đề. Protocol này hỗ trợ **Range request**, để tua được.
- **Địa chỉ theo chương id, không theo đường dẫn** *(người dùng đồng ý)*: ví dụ `n2a-media://chapter/<id>/video` và `n2a-media://chapter/<id>/subtitle`. Mỗi lần nhận yêu cầu, main tra DB để biết tên file hiện tại trong `out/`. Đổi thứ tự hay đổi tiêu đề (file đổi tên) không làm hỏng địa chỉ, và renderer không bao giờ biết đường dẫn thật. Id không tồn tại, hoặc file nằm ngoài thư viện đang mở, thì bị từ chối.
- Chromium chỉ nhận phụ đề dạng WebVTT, nên protocol đổi `.srt` sang WebVTT khi phục vụ *(quyết định của Claude)*. File `.srt` trên đĩa giữ nguyên cho VLC.

### 3.2 Giao diện

```
┌ Đang nghe: Truyện A · Chương 13: … ─────────────────────────┐
│                [ ảnh bìa / GIF trong video ]                 │
│         "…phụ đề câu đang đọc hiện ở đây…"                   │
│  ⏮  ⏪15s  ▶/⏸  15s⏩  ⏭    ──────●──────────  07:12 / 13:05 │
│  [Ẩn phụ đề]                                                 │
└──────────────────────────────────────────────────────────────┘
```

- Có nút **Nghe** ở mỗi chương đã có video, và **Nghe tiếp** ở mỗi truyện có vị trí đã lưu. Thanh phát luôn hiện ở đáy cửa sổ trong khi chuyển màn hình. Mở rộng ra thì xem được hình và phụ đề cỡ lớn.
- Điều khiển: phát/dừng, tua ±15 giây, chương trước/kế, thanh thời gian, bật/tắt phụ đề.
- **Chương trước** *(người dùng đồng ý)*: đang nghe quá 3 giây thì quay về đầu chương hiện tại; trong 3 giây đầu thì chuyển sang chương trước có video.
- Phím media của Windows hoạt động qua `navigator.mediaSession`. Thông tin hiện ra gồm tên truyện, tên chương và **thumbnail** của truyện. Chưa chắc `mediaSession` của Electron nhận phím media khi cửa sổ không được chọn hoặc bị ẩn (mục 5). Nếu không được thì dùng `globalShortcut` đăng ký `MediaPlayPause`, `MediaNextTrack`, `MediaPreviousTrack` *(người dùng đồng ý)*.

### 3.3 Tự sang chương kế

- Hết chương thì phát chương có vị trí kế tiếp trong cùng truyện mà **đã có video**. Chương chưa có video hoặc mất file video thì bị bỏ qua.
- Chương lệch phiên bản vẫn được phát bằng video hiện có.
- Tới chương cuối thì dừng, hiện "Đã nghe hết các chương có video". Khi có chương mới xong, nút **Nghe tiếp** dẫn tới chương đó.

### 3.4 Nhớ vị trí

- Thêm bảng vị trí nghe qua cơ chế nâng schema (giai đoạn 2): mỗi truyện lưu chương id, giây, thời điểm cập nhật.
- Ghi khoảng mỗi 5 giây khi đang phát, và ngay khi dừng, chuyển chương, đóng cửa sổ hoặc thoát app *(quyết định của Claude)*.
- Cửa sổ chính tắt `backgroundThrottling`, để việc ghi mỗi 5 giây vẫn chạy đúng nhịp khi cửa sổ bị ẩn (khay ở giai đoạn 3c). Main cũng ghi vị trí khi nhận sự kiện tạm dừng, chuyển chương hay thoát *(người dùng đồng ý)*.
- Nghe tiếp thì lùi lại khoảng 3 giây so với vị trí đã lưu, để có ngữ cảnh. Đã nghe gần hết chương (còn dưới 5 giây) thì nghe tiếp từ chương kế.
- Vị trí gắn với chương id, nên đổi thứ tự chương không làm mất vị trí.
- Video của chương bị tạo lại thì vị trí vẫn giữ theo giây. Nếu vượt thời lượng mới thì về đầu chương.
- Chương có vị trí đã lưu bị xoá thì vị trí chuyển sang đầu chương kế có video; không còn chương nào thì xoá vị trí. Xoá truyện thì xoá vị trí của truyện đó (giai đoạn 2, mục 3.8).

### 3.5 Khi file thay đổi trong lúc phát

Chương đang phát bị đổi thứ tự (file đổi tên) hoặc được tạo lại (file thay mới): trình phát tiếp tục với file đang mở nếu được. Nếu không, nó tải lại theo địa chỉ chương id và tua về đúng giây đang nghe. Tuyệt đối không crash.

**Thiếu file** *(người dùng đồng ý)*:
- Thiếu `.srt` thì vẫn phát, kèm dòng báo nhỏ "Không có phụ đề".
- Thiếu `.mp4` thì không phát. Chương hiện trạng thái "mất file video" với nút **Tạo lại** (tạo job, như giai đoạn 3a). App kiểm tra file khi mở màn hình truyện và trước khi phát.

**Chương hoặc truyện đang phát bị xoá:** trình phát dừng, hiện "Chương đã bị xoá", không tự chuyển sang chương khác. Vị trí nghe xử lý như mục 3.4.

## 4. Điều kiện hoàn thành

1. Bấm **Nghe** một chương: video phát, phụ đề hiện, tua được bằng thanh thời gian và nút ±15 giây.
2. Hết chương thì tự sang chương kế đã có video, bỏ qua chương chưa có video hoặc mất file. Nút chương trước quay về đầu chương khi đã nghe quá 3 giây.
3. Nghe tới giữa chương 3 rồi thoát app. Mở lại, bấm **Nghe tiếp** ở truyện đó thì phát chương 3 từ chỗ cũ, lùi khoảng 3 giây.
4. Vị trí được nhớ riêng cho từng truyện: nghe xen kẽ hai truyện, mỗi truyện tiếp tục đúng chỗ của nó.
5. Phím media trên bàn phím hoặc tai nghe điều khiển được phát/dừng và chương kế khi cửa sổ không được chọn.
6. Đổi thứ tự, đổi tiêu đề hoặc tạo lại chương đang phát không làm app lỗi. Xoá chương đang phát thì trình phát dừng và báo. Xoá file `.srt` thì vẫn phát được, có báo "Không có phụ đề"; xoá file `.mp4` thì chương hiện "mất file video".
7. Test tự động: logic chọn chương kế, chương trước và lưu/khôi phục vị trí, kể cả khi chương bị xoá (lõi, không cần UI); protocol phục vụ file trả đúng Range, vẫn đúng sau khi file đổi tên, và từ chối id không tồn tại; một test end-to-end phát một video ngắn sinh bằng provider `fake`.

## 5. Rủi ro

- **Phím media khi cửa sổ không được chọn**: chưa kiểm chứng `navigator.mediaSession` của Electron nhận phím media khi cửa sổ không được chọn hoặc bị ẩn. Người xây dựng kiểm tra sớm trên máy Windows; không được thì dùng `globalShortcut` (mục 3.2).

## 6. Để lại cho người xây dựng

Thư viện hay component trình phát, kiểu dáng phụ đề, chuyển SRT sang VTT (tự viết hay dùng thư viện), bố cục khi mở rộng.
