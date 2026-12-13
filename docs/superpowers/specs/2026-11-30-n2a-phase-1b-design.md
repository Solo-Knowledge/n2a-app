# n2a — Giai đoạn 1b: Phụ đề `.srt` và video `.mp4`

Ngày: 2026-11-30
Liên quan: [Roadmap](2026-11-30-n2a-roadmap-design.md) (mục 5.3, 5.4) · Trước: [1a](2026-11-30-n2a-phase-1a-design.md) · Sau: [2](2026-11-30-n2a-phase-2-design.md)

> **[2026-12-13]** Đầu ra theo chương đổi thành `.mp3` + `.srt` (bỏ `.mp4` và nền video của chương); video thành bước ghép riêng theo khoảng chương. Phần phụ đề vẫn áp dụng. Xem [định hướng mới 2026-12-13](2026-12-13-dinh-huong-moi-design.md), mục 5.2–5.3.

Ký hiệu như [giai đoạn 0](2026-11-30-n2a-phase-0-design.md).

## 1. Mục đích

Đổi đầu ra của một lần chuyển thể từ `.mp3` sang **video đọc truyện**: một file `.mp4` (audio kèm ảnh tĩnh hoặc GIF lặp) và một file `.srt` đặt cạnh, có phụ đề khớp với giọng đọc. Từ giai đoạn này trở đi, cặp file này là "đơn vị kết quả" của một chương. Thư viện (giai đoạn 2) và trình phát (giai đoạn 3b) dùng cặp file này.

## 2. Phạm vi

**Làm**
- Mở rộng hợp đồng provider để trả về mốc thời gian theo câu. Provider không bắt buộc phải hỗ trợ.
- Lưu mốc thời gian trong cache cùng với audio.
- Tính dòng thời gian của cả chương và sinh `.srt`.
- Tạo `.mp4` từ audio đã ghép và một ảnh (JPG/PNG tĩnh hoặc GIF lặp). Không có ảnh thì dùng nền mặc định.
- `n2a convert` cho ra `.mp4` + `.srt`.

**Không làm**
- Giữ file `.mp3` riêng: mp4 đã chứa audio (roadmap 5.4).
- Phụ đề vẽ cứng vào hình, video nền, hiệu ứng.
- Vẽ tên truyện lên ảnh mặc định (mục 3.5).
- Ảnh WebP, APNG, hay video làm nền.

## 3. Thiết kế

### 3.1 Mốc thời gian từ provider

`AudioChunk` có thêm trường không bắt buộc:

```ts
sentences?: { text: string; offsetMs: number; durationMs: number }[] | null;
```

- Mốc được tính **tương đối với đầu audio của chunk**, đúng như provider trả về.
- **Ý nghĩa các giá trị** *(quyết định của Claude, người dùng đồng ý)*:
  - Không có trường, `null`, hoặc mảng rỗng: lần gọi này không có mốc. Pipeline tự chia cho chunk đó (mục 3.3). Đây không phải lỗi, và không thử lại.
  - Mảng không rỗng: dùng làm mốc cho chunk đó.
- `text` của từng câu **chỉ dùng để căn chỉnh** với văn bản của chunk (mục 3.3), không dùng để hiển thị. Lý do: edge có thể chia câu khác chunker, đổi hoặc escape ký tự (`&amp;`), hay bỏ dấu câu.
- Provider `edge` lấy trường này từ sự kiện `SentenceBoundary`, đổi offset/duration từ đơn vị 100 ns sang ms.
- Provider `fake`:
  - Mặc định trả về `sentences`. Câu được tách theo quy tắc ở mục 3.3, và độ dài WAV được chia theo số code point. Tổng thời lượng các câu bằng độ dài WAV.
  - Có tuỳ chọn tắt `sentences`, để test được đường tự chia.
  - Có tuỳ chọn trả `text` lệch với văn bản gửi vào, để test được đường căn chỉnh thất bại.
- `ProviderContract` thêm một kiểm tra, chỉ áp dụng khi mảng `sentences` không rỗng *(ngưỡng là quyết định của Claude; người xây dựng được nới nếu edge thật cần, và ghi lại lý do)*:
  - `offsetMs ≥ 0` và `durationMs ≥ 0`;
  - câu sau không bắt đầu trước khi câu trước kết thúc, cho phép chồng tối đa 50 ms;
  - câu cuối kết thúc không muộn hơn độ dài audio cộng 250 ms.

### 3.2 Cache

- Mỗi chunk đọc (`speak=true`) có thêm một file `.json` cùng tên gốc với file audio, kể cả khi không có mốc thời gian. Nội dung gồm số phiên bản định dạng và `sentences`, ví dụ `{ "v": 1, "sentences": [...] }` hoặc `{ "v": 1, "sentences": null }`. Nếu thiếu file này thì chunk của provider không hỗ trợ mốc thời gian sẽ bị đọc lại mãi.
- Thứ tự ghi: ghi `.json.part` và audio `.part` → kiểm tra độ phủ → đổi tên `.json` → đổi tên audio sau cùng. **File audio có mặt nghĩa là chunk đã xong.**
- Chunk được coi là **chưa có** và được đọc lại (ghi đè cả hai file) khi:
  - có audio mà thiếu `.json` (ví dụ cache từ giai đoạn 1a);
  - `.json` không đọc được: JSON hỏng hoặc sai `v`.

  Không trộn hai loại cache.
- Khoá cache và tên file audio giữ như giai đoạn 1a.
- `--keep-work` giữ cả file `.json`.

### 3.3 Dòng thời gian của chương

**Thời điểm bắt đầu của chunk.** Khâu ghép (giai đoạn 1a) giải mã mọi chunk về PCM s16le mono 24 kHz, nên 1 ms bằng 48 byte. Thời điểm bắt đầu của chunk đọc thứ *k* bằng tổng số byte PCM đã ghi trước nó, chia cho 48. Tổng này gồm audio của các chunk trước và mọi khoảng lặng (kể cả khoảng lặng của chunk `break`, được cộng vào chunk đọc đứng trước nó). Không dùng ffprobe để đo, nên kết quả chính xác tới từng mẫu và không bị trôi dần qua các chunk.

**Mốc của một câu** = thời điểm bắt đầu của chunk + `offsetMs`. Mốc được kẹp trong khoảng [đầu chunk, cuối audio của chunk], nên không lấn vào khoảng lặng hay chunk sau.

**Văn bản hiển thị** luôn lấy từ `chunk.text`, tức đúng văn bản được gửi đi đọc, gồm cả dấu `.` mà chunker tự thêm. Không lấy từ `text` của provider.

**Căn chỉnh** *(quyết định của Claude)*: mỗi câu của provider được gán một đoạn liên tiếp của `chunk.text`, bằng cách so `content_signature` (chỉ chữ và số). Câu thứ *i* "ăn" đúng số ký tự chữ-số của nó trong `chunk.text`. Ranh giới được dời tới khoảng trắng gần nhất. Kết quả phải thoả:
- nối các đoạn lại thì ra đúng `chunk.text`: không mất, không lặp chữ;
- nếu chữ-số của provider không khớp với `chunk.text` (ví dụ edge đổi số thành chữ) thì **bỏ mốc của provider cho cả chunk đó** và tự chia.

Thuật toán cụ thể do người xây dựng chọn, miễn là thoả các điều trên.

**Tự chia** (chunk không có mốc, hoặc căn chỉnh thất bại; roadmap 5.3):
- Tách `chunk.text` thành câu bằng **đúng regex ranh giới câu của chunker** (`[.!?…]+["”’)]*\s+`). Chỉ tách ở mức câu, không tách tiếp tại `, ; :`.
- Chia thời lượng audio thực của chunk (không tính khoảng lặng sau nó) theo tỉ lệ số code point của từng câu.

**Tiêu đề chương:** chunker luôn để tiêu đề thành chunk riêng, nên tiêu đề luôn là dòng phụ đề riêng, không gộp với câu trước hay sau. Chunk `break` (`***`) không có phụ đề.

### 3.4 Sinh `.srt`

Quy tắc trình bày *(quyết định của Claude)*:
- Mỗi câu thành một hoặc nhiều cue. **Một cue không bao giờ chứa hai câu.**
- Mỗi cue có tối đa 2 dòng chữ, mỗi dòng tối đa 42 code point. Câu dài hơn 84 code point được tách thành nhiều cue: tách tại `, ; :` trước, rồi tại khoảng trắng. Thời gian của câu được chia cho các cue theo tỉ lệ số code point. Trong một cue, chỉ xuống dòng tại khoảng trắng.
- Cue kết thúc lúc câu (hoặc phần câu) đọc xong. Cue không kéo dài qua khoảng lặng, nên khoảng lặng giữa các đoạn không có chữ.
- Thời lượng tối thiểu 1 giây. Khi các quy tắc mâu thuẫn, thứ tự ưu tiên là:
  1. không chồng lên cue sau;
  2. không kết thúc sau thời lượng audio;
  3. hiện ít nhất 1 giây.

  Tức là cue ngắn được kéo dài tới tối đa 1 giây, nhưng dừng lại ở đầu cue sau. Cue sau không bao giờ bị đẩy lùi.
- Định dạng: số thứ tự từ 1; mốc `HH:MM:SS,mmm` làm tròn tới ms; một dòng trống giữa các cue; UTF-8 NFC, không BOM; xuống dòng `\r\n` (hợp với trình phát trên Windows), kể cả ở cuối file.

### 3.5 Hình và video

**Ảnh.** CLI nhận `--image <file>`.
- Ảnh hợp lệ khi ffprobe đọc được và thấy một stream hình có codec `mjpeg`, `png` hoặc `gif`. Đuôi file không được dùng để quyết định. Các trường hợp khác (không tồn tại, không đọc được, file mp3, video, WebP, APNG…) đều là lỗi đầu vào, mã thoát 2. Ảnh được kiểm tra ở bước kiểm tra yêu cầu (bước 1 trong `docs/nghiep-vu.md`), trước khi đọc file truyện và trước khi gửi gì đi.
- Ảnh có kênh trong suốt (PNG, GIF) được đặt lên nền tối.
- GIF chỉ có một khung hình được xử lý như ảnh tĩnh hay như GIF đều được, người xây dựng chọn.

**Nền mặc định** *(quyết định của Claude, người dùng đồng ý)*: khi không có `--image`, video có nền đơn sắc tối 1280×720, không chữ. Nền này được dựng bằng nguồn `color` của ffmpeg (`-f lavfi`), **không đóng gói file ảnh nào**. Như vậy bundle esbuild một file, gói zip và Electron sau này không phải tìm đường dẫn tới tài nguyên. Ý "vẽ tên truyện" của roadmap bị bỏ, vì vẽ chữ tiếng Việt bằng ffmpeg cần đóng gói font và cấu hình fontconfig trên Windows. Việc này có thể làm sau.

**Thông số** *(quyết định của Claude, roadmap 5.4)*:
- 1280×720, giữ tỉ lệ ảnh, thêm viền nền tối.
- Ảnh tĩnh và nền mặc định: 1 hình/giây, H.264 `yuv420p`, có `-tune stillimage`.
- GIF: lặp suốt video, giữ tốc độ khung gốc nhưng tối đa 5 hình/giây.
- Audio AAC mono, khoảng 64–96 kbps. Có `+faststart` để trình phát mở nhanh.
- **Thời lượng:** độ dài được đặt bằng thời lượng PCM, ví dụ bằng `-t`. Không chỉ dựa vào `-shortest`, vì ở 1 hình/giây video có thể lệch tới gần 1 giây.

Mp4 được ghép trong **một lượt ffmpeg**, đầu vào là PCM đã ghép (`-f s16le -ar 24000 -ac 1`). Không mã hoá mp3 trung gian.

**Ghi file kết quả.** Không bao giờ được có một cặp lệch (mp4 mới đi với srt cũ). Thứ tự:
1. Sinh nội dung `.srt` và ghi `<tên>.part.srt`. Bước này làm trước ffmpeg, để lỗi ở phụ đề không làm phí lượt mã hoá.
2. Chạy ffmpeg, ghi ra `<tên>.part.mp4` (chỉ rõ `-f mp4`).
3. Xoá `<tên>.srt` cũ, nếu có.
4. Đổi tên `<tên>.part.mp4` → `<tên>.mp4`.
5. Đổi tên `<tên>.part.srt` → `<tên>.srt`.

Ngắt hoặc lỗi trước bước 3 thì cặp file cũ (nếu có) còn nguyên. Ngắt giữa bước 3 và bước 5 thì có thể chỉ còn mp4 mà thiếu srt. Trường hợp này được chấp nhận *(quyết định của Claude, người dùng đồng ý)*, vì thiếu thì thấy ngay, còn lệch thì không. Chạy lại cùng lệnh sẽ làm lại cả hai file từ cache. File `.part.*` còn sót được xoá nếu xoá được. Thời gian từ bước 3 tới bước 5 rất ngắn, nên không cần cơ chế phức tạp hơn.

Sau khi xong, thư mục làm việc (gồm file PCM tạm) được xoá như giai đoạn 1a, trừ khi có `--keep-work`.

### 3.6 CLI

```
n2a convert INPUT [-o OUTPUT.mp4] [--image FILE] [các tuỳ chọn cũ của giai đoạn 1a]
```

- `-o` mặc định là tên file vào, đổi đuôi thành `.mp4`. File `.srt` có cùng tên gốc, đặt cạnh, đuôi viết thường.
- `-o` có đuôi khác `.mp4` (so sánh không phân biệt hoa thường, nên `.MP4` vẫn hợp lệ) thì báo lỗi, mã thoát 2. Lỗi này được kiểm tra ở bước 1, cùng lúc với `--image`.
- File đích đã có thì bị ghi đè, như MVP. Thư mục cha không tồn tại thì xử lý như giai đoạn 1a.
- Thông báo kết quả giữ định dạng của MVP và có thêm file `.srt`, ví dụ:
  `Đã xong: truyen.mp4 + truyen.srt (13:05, 12 đoạn lấy từ cache)`.
  Phần "đoạn lấy từ cache" chỉ hiện khi có. Thời lượng dạng `MM:SS`, như MVP.

## 4. Điều kiện hoàn thành

1. **Test tự động với provider `fake`,** chạy cả hai đường (fake có `sentences`, và fake tắt `sentences`):
   - mốc trong `.srt` tăng dần, các cue không chồng nhau;
   - mỗi cue có tối đa 2 dòng, mỗi dòng tối đa 42 code point;
   - cue ngắn hơn 1 giây chỉ khi cue sau bắt đầu sớm hơn mốc 1 giây;
   - cue cuối kết thúc không muộn hơn thời lượng audio;
   - bỏ mọi khoảng trắng và xuống dòng ở cả hai bên, thì nối văn bản các cue bằng đúng nối `chunk.text` của mọi chunk đọc;
   - tiêu đề là một cue riêng; chunk `break` không sinh cue.
2. **Test căn chỉnh:** fake trả `text` lệch chữ-số thì chunk đó rơi về tự chia, và các bất biến ở điều 1 vẫn đúng.
3. **Test chạy tiếp:** chạy tiếp sau khi ngắt cho ra `.srt` giống hệt từng byte với lần chạy liền một mạch, với cùng đầu vào và provider `fake`. Cache giai đoạn 1a (có audio, thiếu `.json`) thì bị đọc lại. `.json` hỏng cũng bị đọc lại.
4. **Test ghi file:** dùng lỗi giả lập ở từng bước 1–5 của mục 3.5. Không lần nào còn lại mp4 mới đi cùng srt cũ. Lỗi trước bước 3 giữ nguyên cặp file cũ.
5. **Test ảnh:** `--image` là JPG, PNG (có kênh trong suốt), GIF động, và không có ảnh, đều cho ra mp4 mở được. Với mỗi file, ffprobe báo:
   - có stream H.264 `yuv420p` 1280×720 và stream AAC;
   - thời lượng container và thời lượng stream audio lệch thời lượng PCM không quá 0,1 s.
6. **Lỗi đầu vào cho mã thoát 2, trước khi gọi provider:** `--image` không tồn tại, `--image` là file `.txt` hoặc `.mp3`, ảnh hỏng, `-o` sai đuôi.
7. **Test mạng:** edge trả `sentences` không rỗng với một đoạn tiếng Việt nhiều câu, và căn chỉnh với `chunk.text` thành công (không phải tự chia).
8. **Trên máy Windows của người dùng** (gói zip CI): `god-eater-chapter1.txt` (khoảng 12.300 ký tự) cho ra `.mp4` + `.srt`. Mở bằng VLC hoặc mpv thì nghe đủ và thấy phụ đề. Người dùng kiểm tra ở đầu, giữa và cuối chương: mỗi câu hiện ra lệch không quá khoảng 0,5 s so với lúc bắt đầu đọc.
9. `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md` và `README.md` đã cập nhật: đầu ra mp4/srt, `--image`, cache có `.json`, cách căn chỉnh và tự chia phụ đề.

## 5. Rủi ro

- **`text` trong `SentenceBoundary` của edge khác văn bản gửi vào** (đổi số, viết tắt). Khi đó căn chỉnh sẽ thất bại nhiều và phụ đề rơi về tự chia, kém chính xác hơn. Giảm thiểu: điều kiện 7, và đo tỉ lệ chunk phải tự chia trên chương mẫu. Nếu tỉ lệ cao thì người xây dựng báo người dùng.
- **Offset của edge lệch** vì khoảng lặng đầu audio mp3 hoặc độ trễ của bộ giải mã. Nhờ dùng thời lượng PCM thực cho từng chunk, độ lệch không cộng dồn qua các chunk. Người xây dựng tự hiệu chỉnh độ lệch trong chunk nếu cần, và ghi lại cách làm.

## 6. Để lại cho người xây dựng

- Lệnh ffmpeg chính xác, bitrate cụ thể, màu nền.
- Thuật toán căn chỉnh và tách cue chi tiết, miễn là theo quy tắc ở mục 3.3 và 3.4.
- Cách tính tốc độ khung của GIF khi tốc độ gốc thấp hơn 5 hình/giây hoặc không đều.
- Hiệu chỉnh offset của edge (mục 5).
