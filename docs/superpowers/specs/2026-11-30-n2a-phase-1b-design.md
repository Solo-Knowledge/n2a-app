# n2a — Giai đoạn 1b: Phụ đề `.srt` và video `.mp4`

Ngày: 2026-11-30
Liên quan: [Roadmap](2026-11-30-n2a-roadmap-design.md) (mục 5.3, 5.4) · Trước: [1a](2026-11-30-n2a-phase-1a-design.md) · Sau: [2](2026-11-30-n2a-phase-2-design.md)

Ký hiệu như [giai đoạn 0](2026-11-30-n2a-phase-0-design.md).

## 1. Mục đích

Đổi đầu ra của một lần chuyển thể từ `.mp3` sang **video đọc truyện**: một file `.mp4` (audio kèm ảnh tĩnh hoặc GIF lặp) và một file `.srt` đặt cạnh, có phụ đề khớp với giọng đọc. Từ giai đoạn này trở đi, đây là "đơn vị kết quả" của một chương mà thư viện (giai đoạn 2) và trình phát (giai đoạn 3b) dùng tới.

## 2. Phạm vi

**Làm**
- Mở rộng hợp đồng provider để trả về mốc thời gian theo câu (không bắt buộc với mọi provider).
- Lưu mốc thời gian trong cache cùng với audio.
- Tính dòng thời gian của cả chương và sinh `.srt`.
- Tạo `.mp4` từ audio đã ghép và một ảnh (JPG/PNG tĩnh, hoặc GIF lặp), hoặc ảnh mặc định của app.
- `n2a convert` cho ra `.mp4` + `.srt`.

**Không làm**
- Giữ file `.mp3` riêng: mp4 đã chứa audio (roadmap 5.4).
- Phụ đề vẽ cứng vào hình, video nền, hiệu ứng.
- Vẽ tên truyện lên ảnh mặc định (mục 3.5).

## 3. Thiết kế

### 3.1 Mốc thời gian từ provider

- `AudioChunk` có thêm trường không bắt buộc `sentences: { text, offsetMs, durationMs }[]`, tính tương đối với đầu audio của chunk.
- Provider `edge` lấy trường này từ sự kiện `SentenceBoundary`. Provider `fake` sinh mốc thời gian giả nhưng nhất quán: chia đều theo số ký tự, khớp với độ dài WAV nó tạo ra.
- `ProviderContract` có thêm một kiểm tra: nếu provider trả `sentences` thì các mốc tăng dần và không vượt quá độ dài audio (cho phép sai số nhỏ).

### 3.2 Cache

- Mỗi chunk trong cache có thêm file `.json` chứa `sentences`, cùng tên gốc với file audio.
- Thứ tự ghi: ghi `.json.part` và audio `.part`, đổi tên `.json` trước, đổi tên audio sau cùng. File audio có mặt nghĩa là chunk đã xong.
- Chunk trong cache **thiếu `.json`** (cache từ giai đoạn 1a) thì được coi là chưa có, và được đọc lại. Không trộn hai loại.

### 3.3 Dòng thời gian của chương

- Thời điểm bắt đầu của chunk thứ *k* bằng tổng **thời lượng thực** của các chunk trước, cộng các khoảng lặng chèn vào. Thời lượng thực được tính từ số byte PCM ghi ra lúc ghép (ở giai đoạn 1a, khâu ghép đã giải mã mọi chunk về PCM s16le mono 24 kHz), không dùng ffprobe. Cách này cho kết quả chính xác tới từng mẫu.
- Mốc thời gian của một câu trong chương = thời điểm bắt đầu của chunk + `offsetMs`.
- Chunk không có `sentences` (provider không hỗ trợ) thì tự chia: tách câu theo cùng quy tắc của chunker, rồi chia thời lượng chunk theo tỉ lệ số ký tự (roadmap 5.3).
- Tiêu đề chương cũng là một dòng phụ đề.

### 3.4 Sinh `.srt`

Quy tắc trình bày *(quyết định của Claude)*:
- Mỗi dòng phụ đề tối đa 2 dòng chữ, mỗi dòng khoảng 42 ký tự. Câu dài hơn thì tách tại `, ; :`, rồi tại khoảng trắng. Thời gian chia theo tỉ lệ ký tự trong câu.
- Dòng phụ đề hiện ít nhất 1 giây, không chồng lên dòng sau. Khoảng lặng giữa các đoạn không có chữ.
- UTF-8, NFC, xuống dòng `\r\n` (hợp với trình phát trên Windows). Không có BOM.

### 3.5 Hình và video

- **Ảnh:** CLI nhận `--image <file>` (JPG, PNG hoặc GIF). Nếu không có thì dùng **ảnh mặc định đi kèm app**: một file PNG 1280×720 đơn sắc, không chữ *(quyết định của Claude: bỏ ý "vẽ tên truyện" của roadmap, vì vẽ chữ tiếng Việt bằng ffmpeg cần đóng gói font và cấu hình fontconfig trên Windows. Có thể làm sau)*.
- **Thông số** *(quyết định của Claude, roadmap 5.4)*: 1280×720, giữ tỉ lệ ảnh và thêm viền nền tối; ảnh tĩnh ở 1 hình/giây; GIF giữ tốc độ khung gốc nhưng giới hạn tối đa 5 hình/giây; H.264 `yuv420p`, có `-tune stillimage` khi ảnh tĩnh; audio AAC mono khoảng 64–96 kbps; `+faststart` để trình phát mở nhanh; thời lượng video bằng thời lượng audio.
- Ghép mp4 trong **một lượt ffmpeg** từ PCM đã ghép, không mã hoá mp3 trung gian.
- Ghi ra file tạm trong cùng thư mục (ví dụ `<tên>.part.mp4`), xong mới đổi tên. `.srt` được ghi sau khi mp4 đã đổi tên, cũng qua file tạm. Ngắt giữa chừng thì không có file `.mp4` hay `.srt` nào mang tên thật.
- Ảnh không đọc được (ffprobe báo lỗi) thì báo lỗi đầu vào, mã thoát 2, trước khi gửi gì đi.

### 3.6 CLI

```
n2a convert INPUT [-o OUTPUT.mp4] [--image FILE] [các tuỳ chọn cũ]
```

- `-o` mặc định là tên file vào, đổi đuôi `.mp4`. File `.srt` có cùng tên gốc, đặt cạnh.
- `-o` có đuôi khác `.mp4` thì báo lỗi, mã thoát 2.
- Thông báo kết quả: `Đã xong: truyen.mp4 + truyen.srt (13:05, 12 đoạn lấy từ cache)`.

## 4. Điều kiện hoàn thành

1. Test tự động (provider `fake`):
   - mốc `.srt` tăng dần, không chồng nhau;
   - dòng cuối kết thúc không muộn hơn thời lượng video;
   - thời lượng video lệch thời lượng audio không quá 0,1 s;
   - tổng ký tự trong `.srt` (bỏ xuống dòng) bằng văn bản được đọc của chương.
2. Chạy tiếp sau khi ngắt cho ra `.srt` giống hệt lần chạy liền một mạch, với cùng đầu vào và provider `fake`.
3. Test với `--image` là JPG, PNG, GIF và không có ảnh đều cho ra mp4 mở được. ffprobe báo có stream H.264 và AAC.
4. Trên máy Windows của người dùng (gói zip CI), chương mẫu ~16.000 ký tự cho ra `.mp4` + `.srt`. Mở bằng VLC hoặc mpv thì nghe đủ. Kiểm tra ở đầu, giữa và cuối chương: mỗi câu hiện ra lệch không quá khoảng 0,5 s so với lúc bắt đầu đọc.
5. Test mạng: edge trả `sentences` không rỗng với một đoạn tiếng Việt nhiều câu.
6. Ảnh bị hỏng và `-o` sai đuôi cho mã thoát 2.
7. `docs/nghiep-vu.md` và `docs/thiet-ke-he-thong.md` đã cập nhật (đầu ra mp4/srt, cache có `.json`).

## 5. Để lại cho người xây dựng

- Lệnh ffmpeg chính xác, bitrate cụ thể, màu nền.
- Thuật toán tách dòng phụ đề chi tiết, miễn là theo quy tắc ở 3.4.
- Ảnh mặc định trông thế nào.
- Nếu SentenceBoundary của edge có offset lệch vì khoảng lặng đầu hoặc cuối audio, người xây dựng tự hiệu chỉnh và ghi lại cách làm.
