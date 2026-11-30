# n2a — Giai đoạn 1a: Lõi TypeScript tương đương MVP

Ngày: 2026-11-30
Liên quan: [Roadmap](2026-11-30-n2a-roadmap-design.md) · [Nghiệp vụ](../../nghiep-vu.md) · [Thiết kế hệ thống](../../thiet-ke-he-thong.md) · Trước: [0](2026-11-30-n2a-phase-0-design.md) · Sau: [1b](2026-11-30-n2a-phase-1b-design.md)

Ký hiệu như [giai đoạn 0](2026-11-30-n2a-phase-0-design.md).

## 1. Mục đích

Lõi TypeScript làm được **đúng** những gì bản Python đang làm, và chạy trên Windows. Đây là nền móng cho mọi giai đoạn sau. Giai đoạn này cũng làm lộ sớm rủi ro lớn nhất: **bản port edge-tts sang TS có chạy ổn định trên Windows hay không**.

"Tương đương" nghĩa là cùng một file vào, cùng giọng và tốc độ, thì cho ra **cùng danh sách chunk** (văn bản và khoảng lặng), **cùng cách xử lý lỗi**, và **cùng mã thoát** như bản Python. Các điểm khác Python **có chủ ý** được liệt kê ở mục 3.10. Ngoài các điểm đó, mọi chỗ khác Python đều là lỗi.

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
| `text/paragraphs.py` | `core/text/paragraphs.ts` | Regex phải dùng cờ `u`. Dùng `\p{L}`, `\p{N}`, `\p{Cc}`, `\p{Cf}` thay cho `str.isalnum`/`unicodedata.category`. Chữ thường đầu dòng dùng `\p{Ll}`. `\d` của Python khớp mọi chữ số Unicode, nên phải đổi thành `\p{Nd}` (ví dụ trong mẫu `^chương\s+\d+`) |
| `text/chunker.py` | `core/text/chunker.ts` | **Mọi phép tính trên chuỗi đều theo code point** như Python, không theo UTF-16 code unit: đo độ dài, cắt chuỗi, tìm vị trí (`rfind`), cắt cứng tại `max_chars`. Cắt cứng không bao giờ được tách đôi một cặp surrogate |
| `providers/base.py` | `core/providers/base.ts` | Interface, kiểu dữ liệu, các lớp lỗi, registry |
| `providers/edge.py` | `core/providers/edge.ts` | File duy nhất được import thư viện edge-tts |
| `providers/fake.py` | `core/providers/fake.ts` | Sinh WAV im lặng, `failures`, `truncate`, `calls`. Độ dài WAV tính theo số code point |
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

Khoá cache do bản TS tự định nghĩa và không cần giống chuỗi `cache_key_part()` của Python (ví dụ Python ghi `rate=1.0`, JS ghi `1`). Khoá vẫn phải đổi khi provider, giọng, tốc độ, âm lượng, cao độ hoặc nội dung chunk đổi (BR-06).

### 3.2 Chọn bản port edge-tts

Đây là việc đầu tiên của giai đoạn, làm như một spike **tối đa 1 ngày làm việc**. Hết thời gian mà chưa có bản nào đạt thì dừng và báo người dùng. Các ứng viên gồm `msedge-tts`, `edge-tts-universal`, `@andresaya/edge-tts`, `@twn39/edgetts-js`, và các bản mới hơn nếu có.

Spike dựng luôn workflow test mạng chạy tay ở mục 3.8, vì tiêu chí 1 cần workflow này.

Tiêu chí, theo thứ tự quan trọng:
1. Tổng hợp được giọng `vi-VN-HoaiMyNeural` trong Node **trên Windows** (thử qua CI, bằng một job chạy tay có mạng).
2. Đã dùng cơ chế xác thực mới (Sec-MS-GEC).
3. Trả về sự kiện `SentenceBoundary` có offset và duration. Nếu thiếu thì giai đoạn 1b không làm được phụ đề chuẩn.
4. Còn được bảo trì (commit hoặc bản phát hành gần đây).
5. Cho phép đặt rate/volume/pitch và liệt kê giọng.

Bản đạt trên CI rồi vẫn phải được thử lại trên máy Windows của người dùng (điều kiện 4 ở mục 4): runner CI chạy từ IP của Azure, có thể được Microsoft đối xử khác với IP gia đình.

Kết quả spike được ghi trong `docs/thiet-ke-he-thong.md`: bản nào được chọn, vì sao, và các ứng viên bị loại vì lý do gì. Nếu **không bản nào** đạt cả tiêu chí 1 và 3, dừng lại và báo người dùng trước khi đi tiếp.

Lỗi của thư viện được đổi sang `TransientProviderError`/`PermanentProviderError`:
- **Lỗi tạm thời:** lỗi mạng hoặc WebSocket, timeout, không nhận được byte audio nào, và **mọi lỗi không xếp được vào loại nào** (giống cách Python xử lý `EdgeTTSException`).
- **Lỗi cố định:** tham số sai, giọng không tồn tại, phản hồi sai định dạng.

**Timeout:** mỗi lời gọi `synthesize` có hạn chót tổng, mặc định **60 giây**, và có thể đổi được trong test. Bản port TS không có sẵn timeout như `aiohttp` của Python, nên không có hạn chót thì một kết nối WebSocket im lặng sẽ treo cả lần chạy. Hết hạn thì tính là lỗi tạm thời, và kết nối phải được đóng.

### 3.3 ffmpeg *(quyết định của Claude)*

Đường dẫn `ffmpeg`/`ffprobe` được xác định theo thứ tự:
1. Biến môi trường `N2A_FFMPEG`/`N2A_FFPROBE`;
2. Bản đi kèm, lấy từ package npm cung cấp binary sẵn cho Windows và Linux (ví dụ `ffmpeg-static`/`ffprobe-static`);
3. `PATH`.

Không tìm được thì báo lỗi `FFmpegMissing` với mã thoát 2, như MVP. Bản đi kèm phải có `libmp3lame` (giai đoạn này) và `libx264`, AAC (giai đoạn 1b): người xây dựng kiểm tra trước khi chọn. Giấy phép GPL chấp nhận được.

- `ffmpeg-static` và `ffprobe-static` là hai package riêng, có thể khác phiên bản. Phải ghi phiên bản của cả hai vào `docs/thiet-ke-he-thong.md`.
- Hai package này tải binary ở bước postinstall, nên `npm ci` cần mạng (cả trên CI). Có cache npm thì đỡ tốn phút chạy CI.
- Thông báo `FFmpegMissing` được viết lại cho hợp với Windows, vì ffmpeg đã đi kèm. Ví dụ: "Không tìm thấy ffmpeg/ffprobe. Đặt biến N2A_FFMPEG/N2A_FFPROBE hoặc cài ffmpeg vào PATH." Đây là điểm khác Python có chủ ý (mục 3.10).

### 3.4 Pipeline

Giữ nguyên luồng và tham số của `docs/thiet-ke-he-thong.md` mục 3.5:
- cache `.n2a/<sha16>/` trong thư mục đang chạy lệnh, cùng cấu trúc khoá chunk (mục 3.1);
- ghi `.part` rồi mới đổi tên;
- retry 1 s / 2 s / 4 s, tối đa 4 lần; lỗi cố định thì không thử lại;
- kiểm tra độ phủ 40% với hằng số 11,5 ký tự/giây, chỉ áp dụng chunk từ 20 chữ trở lên;
- còn chunk lỗi thì không ghép.

`sleep` và thư mục làm việc truyền vào được, để test không phải chờ thật.

**File kết quả qua file tạm** *(khác Python có chủ ý)*: bản Python ghi mp3 thẳng vào file đích, nên ngắt lúc đang mã hoá sẽ để lại mp3 cụt, trái với BR-02. Bản TS mã hoá vào `<tên>.part.mp3` trong cùng thư mục, xong mới đổi tên. Ngắt hoặc lỗi giữa chừng thì không có file nào mang tên thật, và file tạm được xoá nếu xoá được. Cách làm này giống giai đoạn 1b.

**Ctrl+C:**
- `AbortSignal` huỷ các lời gọi provider đang chạy, và **kill các tiến trình ffmpeg/ffprobe con** đang chạy.
- **Đã huỷ thì luôn trả mã 130**, kể cả khi lỗi của ffmpeg (bị Ctrl+C giết cùng nhóm console) xảy ra trước. Lỗi phát sinh sau khi đã huỷ không được biến thành mã 1.
- File `.part` còn sót lại không bao giờ được coi là cache.
- In ra gợi ý chạy lại.
- Trên Windows, phải bắt được `SIGINT` khi chạy trong `cmd` và PowerShell.

### 3.5 CLI

```
n2a convert INPUT [-o OUTPUT] [--provider edge] [--voice vi-VN-HoaiMyNeural] [--rate 1.0] [--concurrency 2] [--keep-work]
n2a voices [--provider edge] [--lang vi]
n2a --version
```

- Thông báo tiếng Việt giữ đúng nội dung như bản Python, để README không phải viết lại. Ngoại lệ duy nhất là thông báo `FFmpegMissing` (mục 3.3).
- **Lỗi parse tham số** (tuỳ chọn lạ, `--rate abc`, thiếu `INPUT`) dùng thông báo mặc định của thư viện parse, không dịch sang tiếng Việt. Mã thoát vẫn là 2, như argparse.
- `--lang ""` được hiểu là không lọc theo ngôn ngữ, như Python.
- Tiến độ in ra stderr: `đoạn i/N`.
- Mã thoát: 0 / 1 / 2 / 130, theo bảng ở `docs/thiet-ke-he-thong.md` mục 3.1.
- Đường dẫn đầu vào kiểu Windows (`C:\…`, có dấu cách, có chữ tiếng Việt) phải chạy được.

### 3.6 Chạy thử trên máy Windows của người dùng *(quyết định của Claude)*

Chưa có bộ cài, nên CI (job Windows) tạo artifact `n2a-cli-windows.zip`. Gói gồm file CLI đã gộp, `ffmpeg.exe`/`ffprobe.exe`, và `n2a.cmd` gọi `node` với file CLI.

Người dùng cài Node LTS trên Windows một lần, giải nén gói, rồi chạy `n2a.cmd convert …` trong terminal Windows. Việc này không cần dựng môi trường phát triển trên Windows.

- `n2a.cmd` phải trả lại mã thoát của `node` (`exit /b %ERRORLEVEL%`).
- Mã 130 được kiểm tra bằng cách chạy thẳng `node <cli>.js`. Khi chạy qua `.cmd`, chấp nhận việc cmd hỏi "Terminate batch job (Y/N)?" sau Ctrl+C.
- Gói zip nặng khoảng 100 MB vì có ffmpeg. Chỉ tạo khi push vào `main` hoặc chạy tay, và đặt `retention-days: 14`.

Nếu người xây dựng làm được một file `.exe` đứng riêng (Node SEA) mà không tốn nhiều công thì có thể dùng thay (cách này cũng bỏ được hộp thoại Y/N của cmd). Không bắt buộc.

### 3.7 Kiểm chứng tương đương với bản Python

1. **Golden file:** trước khi xoá Python, viết một script sinh golden đặt trên `main` (ví dụ `scripts/golden_from_python.py`) và **chạy nó trên một worktree của `backup`**. Không commit gì vào `backup`, vì đó là ảnh chụp cố định. Script lấy một bộ văn bản mẫu **tự soạn** (không phải truyện có bản quyền) và ghi ra JSON gồm:
   - danh sách đoạn (`kind`, `text`);
   - danh sách chunk (`text`, `speak`, `pause_after_ms`), với `max_chars` 1000, 200 và 50.

   Văn bản mẫu và JSON đặt trong **thư mục fixture giữ nguyên byte** (`-text` trong `.gitattributes`, xem giai đoạn 0 mục 3.4) và được commit cùng test. Test TS so khớp tuyệt đối với JSON.

   Bộ văn bản mẫu phải phủ các trường hợp: BOM, `\r\n`, ký tự ẩn, NFD cần chuẩn hoá, dòng bị ngắt giữa câu, `***`/`____`, "Chương N" ở giữa, "Chương" đi với chữ số không phải ASCII (ví dụ `Chương １`), câu dài hơn giới hạn không có dấu câu, emoji hoặc ký tự ngoài BMP, và một emoji nằm đúng ở vị trí cắt cứng.
2. **Chương mẫu thật:** chạy cùng việc trên `god-eater-chapter1.txt` (khoảng 12.300 ký tự, đã bị gitignore, chỉ có trên máy người dùng), so khớp danh sách chunk giữa Python và TS. Có thể dùng một lệnh ẩn hoặc một script để in chunk ra.
3. **Port bộ test:** mỗi test trong `tests/` (57 hàm test, nhiều hơn khi tính các ca parametrize) có test TS tương ứng. Trong đó có:
   - bất biến **"nối `content_signature` của các chunk = nối `content_signature` của các đoạn"**, tức các ký tự chữ và số không bị mất hay lặp, kèm `len(chunk) ≤ max_chars`. Test sinh văn bản ngẫu nhiên dùng một bộ sinh có seed của riêng TS, không cần trùng dữ liệu với Python;
   - `ProviderContract` chạy với `fake`, và với `edge` trong bộ test mạng.

### 3.8 Test mạng

Test gọi edge-tts thật được tách riêng (ví dụ một file cấu hình Vitest riêng, hoặc biến môi trường). Chúng chạy trong một workflow CI chạy tay (`workflow_dispatch`) trên cả hai runner, và không nằm trong checks bắt buộc. Workflow này được dựng ngay trong spike (mục 3.2).

### 3.9 Dọn Python (bước cuối)

Khi các điều kiện 1–9 ở mục 4 đã đạt:
- Xoá `src/n2a/`, `tests/` (Python), `pyproject.toml`, `uv.lock`.
- Khai báo `bin` (`n2a`) trong `package.json`. Giai đoạn 0 cố ý để việc này tới khi Python bị xoá.
- Xoá script golden khỏi `main` **hoặc** giữ lại kèm ghi chú "chỉ chạy được trên `backup`". Người xây dựng chọn. JSON golden vẫn được giữ.
- Cập nhật `factory/checks.sh` (chỉ còn phần TS), `AGENTS.md`, `README.md`, `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md` theo stack mới. Nội dung nghiệp vụ không đổi, chỉ đổi phần công nghệ, đường dẫn, lệnh, và các điểm ở mục 3.10.

### 3.10 Điểm khác Python có chủ ý

| Điểm | Python | TS | Lý do |
|---|---|---|---|
| Ghi file kết quả | Ghi thẳng vào file đích | Qua `<tên>.part.mp3` rồi đổi tên | BR-02: ngắt lúc mã hoá không để lại mp3 cụt |
| Thông báo `FFmpegMissing` | Gợi ý `sudo apt install ffmpeg` | Gợi ý cho Windows và biến môi trường | ffmpeg đã đi kèm |
| Thông báo lỗi parse tham số | Của argparse | Của thư viện parse mới (vẫn mã 2) | Không cần giống từng chữ |
| Timeout lời gọi edge | Do thư viện Python | Hạn chót tổng 60 s cho mỗi lời gọi | Bản port TS không có sẵn |
| Mã thoát khi Ctrl+C trùng lúc ffmpeg lỗi | Có thể ra 1 | Luôn ra 130 | Hành vi rõ ràng |
| Định dạng khoá cache | `repr(float)` | Định dạng riêng | Không cần tương thích cache |

## 4. Điều kiện hoàn thành

1. Ghi lại kết quả chọn bản port edge-tts (mục 3.2). Bản được chọn đã tổng hợp tiếng Việt thành công trên `windows-latest`, và đã thấy `SentenceBoundary` trả về.
2. Mọi test port từ Python và test golden đều qua trên CI Linux và Windows.
3. Bất biến `content_signature` (mục 3.7.3) qua trên toàn bộ văn bản mẫu và trên test sinh ngẫu nhiên.
4. Trên máy Windows của người dùng, từ gói zip của CI, `n2a.cmd convert <chương mẫu>` cho ra `.mp3` nghe đủ từ đầu đến cuối. Danh sách chunk khớp với bản Python.
5. Ngắt bằng Ctrl+C giữa chừng (trên Windows), chạy lại cùng lệnh thì báo một số đoạn lấy từ cache và không đọc lại từ đầu. Mã thoát lúc ngắt là 130, đo bằng cách chạy thẳng `node <cli>.js`. Ngắt đúng lúc đang ghép thì không có file `.mp3` nào mang tên thật.
6. Các tình huống ngoại lệ ở `docs/nghiep-vu.md` mục 6 cho đúng mã thoát, có test tự động với provider `fake`: file không tồn tại, không phải UTF-8, rỗng, thiếu ffmpeg, tham số sai (cả lỗi parse), chunk lỗi sau 4 lần, audio cụt.
7. Có test tự động với `fake` + `AbortSignal` cho Ctrl+C, kiểm tra ba điều: mã 130; file `.part` không được dùng lại như cache; chạy lại thì báo một số đoạn lấy từ cache. Có test kiểm tra lỗi trong lúc ghép không để lại file `.mp3` mang tên thật.
8. Có test cho timeout của provider edge, dùng server giả hoặc transport bị chặn: hết hạn thì ra `TransientProviderError` và được thử lại.
9. Test ranh giới qua: thư viện edge-tts chỉ xuất hiện trong `core/providers/edge.ts`.
10. Code Python đã bị xoá khỏi `main`. `package.json` đã có `bin`. Tài liệu, `AGENTS.md` và `checks.sh` đã cập nhật. CI xanh sau khi xoá.

## 5. Cách làm

Làm trực tiếp theo kế hoạch *(quyết định của Claude, xem giai đoạn 0)*. Làm theo TDD, port từng module theo thứ tự như MVP: provider base/fake → text → ffmpeg → pipeline → edge → CLI. Spike edge-tts (mục 3.2, tối đa 1 ngày) được làm **trước tiên** vì nó có thể làm đổi kế hoạch.

## 6. Rủi ro

- **Bản port edge-tts bị Microsoft chặn hoặc hỏng.** Giảm thiểu: bọc trong provider, có spike trên Windows, ghi lại ứng viên dự phòng.
- **Khác biệt regex Unicode giữa Python và JS** làm lệch cách tách đoạn hoặc chunk. Giảm thiểu: quy tắc ở mục 3.1 và golden file (mục 3.7).
- **Hằng số 11,5 ký tự/giây** có thể không khớp nếu bản port trả audio khác định dạng hoặc bitrate. Đo lại trên chương mẫu. Nếu lệch nhiều thì hiệu chỉnh và ghi vào tài liệu.
- **CI đạt nhưng máy người dùng bị chặn** (khác IP). Giảm thiểu: thử lại trên máy người dùng ngay sau spike (mục 3.2).

## 7. Để lại cho người xây dựng

Thư viện parse tham số CLI, cách giới hạn song song (tự viết hay dùng thư viện), cấu trúc test, định dạng audio trung gian của provider edge (mp3 24 kHz như MVP nếu thư viện hỗ trợ), định dạng chính xác của khoá cache, tên thư mục fixture.
