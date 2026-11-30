# n2a — Giai đoạn 3b: App — trình phát

Ngày: 2026-11-30
Liên quan: [Roadmap](2026-11-30-n2a-roadmap-design.md) (mục 5.7) · Trước: [3a](2026-11-30-n2a-phase-3a-design.md) · Sau: [3c](2026-11-30-n2a-phase-3c-design.md)

Ký hiệu như [giai đoạn 0](2026-11-30-n2a-phase-0-design.md).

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
- Nghe khi đã thu nhỏ xuống khay (khay ở giai đoạn 3c; khi đó trình phát phải tiếp tục kêu).

## 3. Thiết kế

### 3.1 Phục vụ file cho trình phát

- Renderer không đọc file trực tiếp. Main đăng ký một protocol riêng (ví dụ `n2a-media://`) để phục vụ file trong `out/`. Protocol này hỗ trợ **Range request**, để tua được. Nó chỉ phục vụ file nằm trong thư viện đang mở.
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
- Phím media của Windows hoạt động qua `navigator.mediaSession`. Thông tin hiện ra gồm tên truyện, tên chương và ảnh bìa.

### 3.3 Tự sang chương kế

- Hết chương thì phát chương có vị trí kế tiếp trong cùng truyện mà **đã có video**. Chương chưa có video thì bị bỏ qua.
- Chương lệch phiên bản vẫn được phát bằng video hiện có.
- Tới chương cuối thì dừng, hiện "Đã nghe hết các chương có video". Khi có chương mới xong, nút **Nghe tiếp** dẫn tới chương đó.

### 3.4 Nhớ vị trí

- Thêm bảng vị trí nghe qua cơ chế nâng schema (giai đoạn 2): mỗi truyện lưu chương id, giây, thời điểm cập nhật.
- Ghi khoảng mỗi 5 giây khi đang phát, và ngay khi dừng, chuyển chương, đóng cửa sổ hoặc thoát app *(quyết định của Claude)*.
- Nghe tiếp thì lùi lại khoảng 3 giây so với vị trí đã lưu, để có ngữ cảnh. Đã nghe gần hết chương (còn dưới 5 giây) thì nghe tiếp từ chương kế.
- Vị trí gắn với chương id, nên đổi thứ tự chương không làm mất vị trí.
- Video của chương bị tạo lại thì vị trí vẫn giữ theo giây. Nếu vượt thời lượng mới thì về đầu chương.

### 3.5 Khi file thay đổi trong lúc phát

Chương đang phát bị đổi thứ tự (file đổi tên) hoặc được tạo lại (file thay mới): trình phát tiếp tục với file đang mở nếu được. Nếu không, nó tải lại file mới và tua về đúng giây đang nghe. Tuyệt đối không crash.

## 4. Điều kiện hoàn thành

1. Bấm **Nghe** một chương: video phát, phụ đề hiện, tua được bằng thanh thời gian và nút ±15 giây.
2. Hết chương thì tự sang chương kế đã có video, bỏ qua chương chưa có video.
3. Nghe tới giữa chương 3 rồi thoát app. Mở lại, bấm **Nghe tiếp** ở truyện đó thì phát chương 3 từ chỗ cũ, lùi khoảng 3 giây.
4. Vị trí được nhớ riêng cho từng truyện: nghe xen kẽ hai truyện, mỗi truyện tiếp tục đúng chỗ của nó.
5. Phím media trên bàn phím hoặc tai nghe điều khiển được phát/dừng và chương kế khi cửa sổ không được chọn.
6. Đổi thứ tự hoặc tạo lại chương đang phát không làm app lỗi.
7. Test tự động: logic chọn chương kế và lưu/khôi phục vị trí (lõi, không cần UI); protocol phục vụ file trả đúng Range và từ chối đường dẫn ngoài thư viện; một test end-to-end phát một video ngắn sinh bằng provider `fake`.

## 5. Để lại cho người xây dựng

Thư viện hay component trình phát, kiểu dáng phụ đề, chuyển SRT sang VTT (tự viết hay dùng thư viện), bố cục khi mở rộng.
