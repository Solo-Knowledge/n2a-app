# n2a — Giai đoạn 1a: Lõi TypeScript tương đương MVP

Ngày: 2026-11-30
Liên quan: [Roadmap](2026-11-30-n2a-roadmap-design.md) · [Nghiệp vụ](../../nghiep-vu.md) · [Thiết kế hệ thống](../../thiet-ke-he-thong.md) · Trước: [0](2026-11-30-n2a-phase-0-design.md) · Sau: [1b](2026-11-30-n2a-phase-1b-design.md)

Ký hiệu như [giai đoạn 0](2026-11-30-n2a-phase-0-design.md).

## 1. Mục đích

Lõi TypeScript làm được **đúng** những gì bản Python đang làm, và chạy trên Windows. Đây là nền móng cho mọi giai đoạn sau. Giai đoạn này cũng làm lộ sớm rủi ro lớn nhất: **bản port edge-tts sang TS có chạy ổn định trên Windows hay không**.

"Tương đương" nghĩa là cùng một file vào, cùng giọng và tốc độ, thì cho ra **cùng danh sách chunk** (văn bản và khoảng lặng), **cùng cách xử lý lỗi**, và **cùng mã thoát** như bản Python.

## 2. Phạm vi

**Làm**
- Port toàn bộ `src/n2a/` sang `src/core/` và `src/cli/`. Mọi quy tắc trong `docs/nghiep-vu.md` (BR-01 tới BR-07) và hành vi trong `docs/thiet-ke-he-thong.md` mục 3 giữ nguyên ý nghĩa.
- Chọn bản port edge-tts sau khi thử thực tế, rồi bọc nó trong provider `edge`.
- Port provider `fake` và bộ `ProviderContract`.
- Lấy `ffmpeg`/`ffprobe` kèm theo, để người dùng không phải tự cài.
- CLI `n2a convert` và `n2a voices`, cùng tuỳ chọn và cùng mã thoát như MVP. Đầu ra vẫn là `.mp3`.
- CI tạo gói chạy thử CLI cho Windows.
- Khi mọi điều kiện ở mục 4 đã đạt: xoá code Python khỏi `main` và cập nhật tài liệu.

**Không làm**
- Phụ đề, video, mốc thời gian câu (giai đoạn 1b). Tuy vậy, bản port edge-tts được chọn **phải** hỗ trợ `SentenceBoundary` (mục 3.2).
- Thư viện, SQLite (giai đoạn 2).
- Tương thích cache `.n2a/` với bản Python. Cache cũ được bỏ qua và đọc lại từ đầu, chấp nhận được.

## 3. Thiết kế

### 3.1 Ánh xạ module

| Python | TypeScript | Ghi chú |
|---|---|---|
| `text/loader.py` | `core/text/loader.ts` | UTF-8 chặt (byte sai thì lỗi, không thay bằng `�`), bỏ BOM |
| `text/paragraphs.py` | `core/text/paragraphs.ts` | Regex phải dùng cờ `u`. Lớp ký tự Unicode `\p{L}`, `\p{N}`, `\p{Cc}`, `\p{Cf}` thay cho `str.isalnum`/`unicodedata.category`. Chữ thường đầu dòng dùng `\p{Ll}` |
| `text/chunker.py` | `core/text/chunker.ts` | Độ dài tính theo **code point** như Python, không theo UTF-16 code unit |
| `providers/base.py` | `core/providers/base.ts` | Interface, kiểu dữ liệu, các lớp lỗi, registry |
| `providers/edge.py` | `core/providers/edge.ts` | File duy nhất được import thư viện edge-tts |
| `providers/fake.py` | `core/providers/fake.ts` | Sinh WAV im lặng, `failures`, `truncate`, `calls` |
| `audio/ffmpeg.py` | `core/media/ffmpeg.ts` | Gọi tiến trình con bằng `child_process.spawn` với mảng tham số, không qua shell |
| `pipeline.py` | `core/pipeline.ts` | Hàm `convert()` async; giới hạn số lời gọi song song; nhận `AbortSignal` |
| `cli.py` | `cli/main.ts` | |

Hợp đồng provider (TS), tên chính xác do người xây dựng chọn:

```ts
interface TTSProvider {
  readonly name: string;
  readonly maxChunkChars: number;
  synthesize(text: string, settings: SynthesisSettings, signal?: AbortSignal): Promise<AudioChunk>;
  listVoices(language?: string): Promise<Voice[]>;
}
```

### 3.2 Chọn bản port edge-tts

Đây là việc đầu tiên của giai đoạn, làm như một spike có giới hạn thời gian. Các ứng viên gồm `msedge-tts`, `edge-tts-universal`, `@andresaya/edge-tts`, `@twn39/edgetts-js`, và các bản mới hơn nếu có.

Tiêu chí, theo thứ tự quan trọng:
1. Tổng hợp được giọng `vi-VN-HoaiMyNeural` trong Node **trên Windows** (thử qua CI, bằng một job chạy tay có mạng).
2. Đã dùng cơ chế xác thực mới (Sec-MS-GEC).
3. Trả về sự kiện `SentenceBoundary` có offset và duration. Nếu thiếu thì giai đoạn 1b không làm được phụ đề chuẩn.
4. Còn được bảo trì (commit hoặc bản phát hành gần đây).
5. Cho phép đặt rate/volume/pitch và liệt kê giọng.

Kết quả spike được ghi trong `docs/thiet-ke-he-thong.md`: bản nào được chọn, vì sao, và các ứng viên bị loại vì lý do gì. Nếu **không bản nào** đạt cả tiêu chí 1 và 3, dừng lại và báo người dùng trước khi đi tiếp.

Việc đổi lỗi của thư viện sang `TransientProviderError`/`PermanentProviderError` theo tinh thần MVP: lỗi mạng, timeout, không nhận được audio thì là lỗi tạm thời; tham số sai, giọng không tồn tại thì là lỗi cố định.

### 3.3 ffmpeg *(quyết định của Claude)*

Đường dẫn `ffmpeg`/`ffprobe` được xác định theo thứ tự:
1. Biến môi trường `N2A_FFMPEG`/`N2A_FFPROBE`;
2. Bản đi kèm, lấy từ package npm cung cấp binary sẵn cho Windows và Linux (ví dụ `ffmpeg-static`/`ffprobe-static`);
3. `PATH`.

Không tìm được thì báo lỗi `FFmpegMissing` với mã thoát 2, như MVP. Bản đi kèm phải có `libmp3lame` (giai đoạn này) và `libx264`, AAC (giai đoạn 1b): người xây dựng kiểm tra trước khi chọn. Giấy phép GPL chấp nhận được.

### 3.4 Pipeline

Giữ nguyên luồng và tham số của `docs/thiet-ke-he-thong.md` mục 3.5:
- cache `.n2a/<sha16>/` trong thư mục đang chạy lệnh, cùng khoá chunk;
- ghi `.part` rồi mới đổi tên;
- retry 1 s / 2 s / 4 s, tối đa 4 lần; lỗi cố định thì không thử lại;
- kiểm tra độ phủ 40% với hằng số 11,5 ký tự/giây, chỉ áp dụng chunk từ 20 chữ trở lên;
- còn chunk lỗi thì không ghép.

`sleep` và thư mục làm việc truyền vào được, để test không phải chờ thật.

Ctrl+C: `AbortSignal` huỷ các lời gọi đang chạy, không để lại file `.part` bị coi là cache, và trả mã thoát 130 kèm gợi ý chạy lại. Trên Windows, phải xử lý được cả `SIGINT` khi chạy trong `cmd`/PowerShell.

### 3.5 CLI

```
n2a convert INPUT [-o OUTPUT] [--provider edge] [--voice vi-VN-HoaiMyNeural] [--rate 1.0] [--concurrency 2] [--keep-work]
n2a voices [--provider edge] [--lang vi]
n2a --version
```

- Thông báo tiếng Việt giữ đúng nội dung như bản Python, để README không phải viết lại.
- Tiến độ in ra stderr: `đoạn i/N`.
- Mã thoát: 0 / 1 / 2 / 130, theo bảng ở `docs/thiet-ke-he-thong.md` mục 3.1.
- Đường dẫn đầu vào kiểu Windows (`C:\…`, có dấu cách, có chữ tiếng Việt) phải chạy được.

### 3.6 Chạy thử trên máy Windows của người dùng *(quyết định của Claude)*

Chưa có bộ cài, nên CI (job Windows) tạo artifact `n2a-cli-windows.zip`. Gói gồm file CLI đã gộp, `ffmpeg.exe`/`ffprobe.exe`, và `n2a.cmd` gọi `node` với file CLI.

Người dùng cài Node LTS trên Windows một lần, giải nén gói, rồi chạy `n2a.cmd convert …` trong terminal Windows. Việc này không cần dựng môi trường phát triển trên Windows.

Nếu người xây dựng làm được một file `.exe` đứng riêng (Node SEA) mà không tốn nhiều công thì có thể dùng thay. Không bắt buộc.

### 3.7 Kiểm chứng tương đương với bản Python

1. **Golden file:** trước khi xoá Python, viết một script chạy trên nhánh `backup`. Script lấy một bộ văn bản mẫu **tự soạn** (không phải truyện có bản quyền), ghi ra JSON danh sách đoạn (`kind`, `text`) và danh sách chunk (`text`, `speak`, `pause_after_ms`) với `max_chars` 1000 và vài giá trị nhỏ (ví dụ 50, 200). Bộ JSON này được commit cùng test. Test TS so khớp tuyệt đối với nó.

   Bộ văn bản mẫu phải phủ các trường hợp: BOM, `\r\n`, ký tự ẩn, NFD cần chuẩn hoá, dòng bị ngắt giữa câu, `***`/`____`, "Chương N" ở giữa, câu dài hơn giới hạn không có dấu câu, emoji hoặc ký tự ngoài BMP.
2. **Chương mẫu thật:** chạy cùng việc trên chương mẫu ~16.000 ký tự nằm trên máy người dùng (không commit), so khớp danh sách chunk giữa Python và TS. Có thể dùng một lệnh ẩn hoặc một script để in chunk ra.
3. **Port bộ test:** mọi test trong `tests/` (khoảng 57 test) có test TS tương ứng, gồm bất biến "nối text các chunk = text đã dọn" và `ProviderContract` chạy với `fake` (và với `edge` trong bộ test mạng).

### 3.8 Test mạng

Test gọi edge-tts thật được tách riêng (ví dụ một file cấu hình Vitest riêng, hoặc biến môi trường). Chúng chạy trong một workflow CI chạy tay (`workflow_dispatch`) trên cả hai runner, và không nằm trong checks bắt buộc.

### 3.9 Dọn Python (bước cuối)

Khi các điều kiện 1–7 ở mục 4 đã đạt:
- Xoá `src/n2a/`, `tests/` (Python), `pyproject.toml`, `uv.lock`.
- Cập nhật `factory/checks.sh` (chỉ còn phần TS), `AGENTS.md`, `README.md`, `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md` theo stack mới. Nội dung nghiệp vụ không đổi, chỉ đổi phần công nghệ, đường dẫn và lệnh.

## 4. Điều kiện hoàn thành

1. Ghi lại kết quả chọn bản port edge-tts (mục 3.2). Bản được chọn đã tổng hợp tiếng Việt thành công trên `windows-latest`, và đã thấy `SentenceBoundary` trả về.
2. Mọi test port từ Python và test golden đều qua trên CI Linux và Windows.
3. Bất biến "nối chunk = text đã dọn" qua trên toàn bộ văn bản mẫu.
4. Trên máy Windows của người dùng, từ gói zip của CI, `n2a.cmd convert <chương mẫu>` cho ra `.mp3` nghe đủ từ đầu đến cuối. Danh sách chunk khớp với bản Python.
5. Ngắt bằng Ctrl+C giữa chừng (trên Windows), chạy lại cùng lệnh thì báo một số đoạn lấy từ cache và không đọc lại từ đầu. Mã thoát lúc ngắt là 130.
6. Các tình huống ngoại lệ ở `docs/nghiep-vu.md` mục 6 cho đúng mã thoát, có test tự động với provider `fake`: file không tồn tại, không phải UTF-8, rỗng, thiếu ffmpeg, tham số sai, chunk lỗi sau 4 lần, audio cụt.
7. Test ranh giới qua: thư viện edge-tts chỉ xuất hiện trong `core/providers/edge.ts`.
8. Code Python đã bị xoá khỏi `main`. Tài liệu, `AGENTS.md` và `checks.sh` đã cập nhật. CI xanh sau khi xoá.

## 5. Cách làm

Làm trực tiếp theo kế hoạch *(quyết định của Claude, xem giai đoạn 0)*. Làm theo TDD, port từng module theo thứ tự như MVP: provider base/fake → text → ffmpeg → pipeline → edge → CLI. Spike edge-tts (mục 3.2) được làm **trước tiên** vì nó có thể làm đổi kế hoạch.

## 6. Rủi ro

- **Bản port edge-tts bị Microsoft chặn hoặc hỏng.** Giảm thiểu: bọc trong provider, có spike trên Windows, ghi lại ứng viên dự phòng.
- **Khác biệt regex Unicode giữa Python và JS** làm lệch cách tách đoạn hoặc chunk. Giảm thiểu: golden file (mục 3.7).
- **Hằng số 11,5 ký tự/giây** có thể không khớp nếu bản port trả audio khác định dạng hoặc bitrate. Đo lại trên chương mẫu. Nếu lệch nhiều thì hiệu chỉnh và ghi vào tài liệu.

## 7. Để lại cho người xây dựng

Thư viện parse tham số CLI, cách giới hạn song song (tự viết hay dùng thư viện), cấu trúc test, định dạng audio trung gian của provider edge (mp3 24 kHz như MVP nếu thư viện hỗ trợ).
