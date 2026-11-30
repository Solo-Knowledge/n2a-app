# Tài liệu thiết kế hệ thống — n2a

> **Lưu ý (2026-11-30):** tài liệu này mô tả bản Python đã bị xoá khỏi `main`; code còn ở nhánh `backup`. Quy tắc nghiệp vụ vẫn là chuẩn để port sang TypeScript ở giai đoạn 1a.

> Phiên bản: 0.1.0 · Cập nhật: 2026-11-30
> Xem thêm: [Tài liệu nghiệp vụ](nghiep-vu.md) · [Spec MVP gốc](superpowers/specs/2026-11-30-n2a-mvp-design.md)

## 1. Mục đích

n2a là công cụ dòng lệnh (Python ≥ 3.11) chuyển một file `.txt` tiếng Việt (UTF-8) thành một file `.mp3` duy nhất, đọc liền mạch, bằng dịch vụ TTS bên ngoài (mặc định: edge-tts).

## 2. Kiến trúc tổng quan

```
             ┌──────────────┐
  argv ────▶ │   cli.py     │  kiểm tra tham số, đổi lỗi thành mã thoát
             └──────┬───────┘
                    │ convert(...)
             ┌──────▼───────┐
             │ pipeline.py  │  bộ điều phối (asyncio)
             └──┬────┬────┬─┘
     ┌──────────┘    │    └───────────┐
┌────▼─────┐   ┌─────▼──────┐   ┌─────▼──────┐
│  text/   │   │ providers/ │   │   audio/   │
│ loader   │   │ base (API) │   │  ffmpeg    │
│paragraphs│   │ edge, fake │   │ probe/ghép │
│ chunker  │   └────────────┘   └────────────┘
└──────────┘
```

Có 4 lớp, mỗi lớp chỉ làm một việc. Hướng phụ thuộc: `cli` → `pipeline` → (`text`, `providers.base`, `audio`).

**Quy tắc ranh giới:** phần lõi chỉ import `providers/base.py`. Thư viện của từng provider chỉ được import trong module của provider đó; ví dụ `edge_tts` chỉ xuất hiện trong `providers/edge.py`.

### Cấu trúc thư mục

| Đường dẫn | Vai trò |
|---|---|
| `src/n2a/cli.py` | Điểm vào `n2a`; các lệnh con `convert`, `voices` |
| `src/n2a/pipeline.py` | Điều phối chuyển đổi: cache, chạy song song, retry, kiểm tra độ phủ, ghép |
| `src/n2a/text/loader.py` | Đọc file, kiểm tra UTF-8, bỏ BOM |
| `src/n2a/text/paragraphs.py` | Làm sạch văn bản, tách và phân loại đoạn |
| `src/n2a/text/chunker.py` | Cắt và gộp đoạn thành chunk theo giới hạn của provider |
| `src/n2a/providers/base.py` | Hợp đồng `TTSProvider`, kiểu dữ liệu, phân loại lỗi, registry |
| `src/n2a/providers/edge.py` | Provider edge-tts |
| `src/n2a/providers/fake.py` | Provider giả cho test |
| `src/n2a/audio/ffmpeg.py` | Đo thời lượng, ghép audio |
| `tests/` | Có cấu trúc giống `src/`; `tests/providers/contract.py` là bộ test chung cho mọi provider |

## 3. Thành phần

### 3.1 CLI (`cli.py`)

- `n2a convert INPUT [-o OUTPUT] [--provider edge] [--voice vi-VN-HoaiMyNeural] [--rate 1.0] [--concurrency 2] [--keep-work]`
- `n2a voices [--provider edge] [--lang vi]`: in ra các dòng `id<TAB>giới tính<TAB>tên`.
- Kiểm tra tham số: `rate > 0`, `concurrency ≥ 1`.
- Hiển thị tiến độ trên stderr: `đoạn i/N`.

**Mã thoát:**

| Mã | Ý nghĩa | Lỗi tương ứng |
|---|---|---|
| 0 | Thành công | — |
| 1 | Lỗi khi đọc hoặc ghép audio | `ChunkFailed`, `ProviderError`, `OSError`, `RuntimeError` |
| 2 | Lỗi đầu vào hoặc môi trường | `InputError` (cả `NothingToSpeak`), `FFmpegMissing`, tham số sai, provider không tồn tại |
| 130 | Người dùng ngắt | `KeyboardInterrupt` |

Với mã 1 và 130, CLI in thêm gợi ý "Chạy lại cùng lệnh để tiếp tục từ đoạn đã xong."

### 3.2 Xử lý văn bản (`text/`)

**loader.** Đọc file dạng bytes, bắt buộc UTF-8, bỏ BOM ở đầu file. Mọi lỗi đều được đổi thành `InputError` với thông báo tiếng Việt.

**paragraphs.**
- `clean_text`: chuẩn hoá Unicode NFC; đổi `\r\n` và `\r` thành `\n`; bỏ ký tự thuộc nhóm `Cc`/`Cf` (trừ `\n`, `\t`); gộp khoảng trắng thừa; trim từng dòng.
- `split_paragraphs`: tách đoạn theo dòng trống. Trong mỗi khối, nếu dòng trước chưa kết thúc câu và dòng sau bắt đầu bằng chữ thường thì nối hai dòng lại (sửa lỗi xuống dòng cứng).
- Phân loại `Paragraph.kind`:
  - `break`: không có ký tự chữ hoặc số nào, ví dụ `***`, `____`.
  - `heading`: đoạn đầu tiên, hoặc khớp `^chương\s+\d+` (không phân biệt hoa thường).
  - `text`: các đoạn còn lại.

**chunker.** `chunk_paragraphs(paragraphs, max_chars) → list[Chunk]`

- `Chunk(index, text, speak, pause_after_ms)`.
- Đoạn không kết thúc bằng `. ! ? …` thì được thêm dấu `.`.
- Đoạn dài hơn `max_chars` được cắt lần lượt theo:
  1. ranh giới câu;
  2. dấu `, ; :`;
  3. khoảng trắng;
  4. cắt cứng.
  Các mảnh liền nhau được gộp lại nếu tổng độ dài vẫn vừa giới hạn.
- Các đoạn `text` ngắn được gộp vào bộ đệm cho tới khi đầy.
- Khoảng lặng sau mỗi chunk:

| Trường hợp | `pause_after_ms` |
|---|---|
| Cuối một chunk đoạn văn | 600 |
| Cuối tiêu đề | 1500 |
| Mảnh giữa của một đoạn bị cắt | 0 |
| `break` (`speak=False`) | 1500 |

- Nếu không có chunk nào cần đọc thì báo `NothingToSpeak`.

### 3.3 Provider (`providers/`)

**Hợp đồng (`base.py`):**

```python
class TTSProvider(Protocol):
    name: str
    max_chunk_chars: int
    async def synthesize(self, text: str, settings: SynthesisSettings) -> AudioChunk: ...
    async def list_voices(self, language: str | None = None) -> list[Voice]: ...
```

- `SynthesisSettings(voice, rate=1.0, volume=1.0, pitch=0.0)`; `cache_key_part()` dùng để tạo khoá cache.
- `AudioChunk(data, format, sample_rate)`; `Voice(id, name, language, gender)`.
- Phân loại lỗi:
  - `ProviderError`: lỗi gốc của mọi provider.
  - `TransientProviderError`: lỗi tạm thời, nên thử lại.
  - `PermanentProviderError`: lỗi cố định, không thử lại.
- Registry: `register(name, factory)`, `get_provider(name)`, `provider_names()`. Các provider tự đăng ký khi `providers/__init__.py` import chúng.

**EdgeProvider (`edge.py`):**
- `max_chunk_chars = 1000`; trả về mp3 24 kHz.
- Đổi tham số sang định dạng edge: `rate` và `volume` thành `±N%`, `pitch` thành `±NHz`.
- Đổi lỗi:
  - Lỗi tạm thời: `NoAudioReceived`, `IncompleteAudio`, `WebSocketError`, `aiohttp.ClientError`, `asyncio.TimeoutError`, các `EdgeTTSException` khác, và trường hợp không nhận được byte nào.
  - Lỗi cố định: `ValueError`, `UnexpectedResponse`, `UnknownResponse`.

**FakeProvider (`fake.py`):** sinh WAV 16 kHz im lặng, độ dài là số ký tự ÷ 14 ÷ rate. Có thể cấu hình `failures` (danh sách lỗi theo từ khoá xuất hiện trong text) và `truncate` (giả lập audio cụt, chỉ còn 10% độ dài). Mọi lần gọi được ghi vào `calls`.

**Thêm provider mới:**
1. Tạo `providers/<ten>.py` cài đặt `TTSProvider` và đổi lỗi của thư viện sang hai loại lỗi chung.
2. Gọi `register(...)` ở cuối module và import module đó trong `providers/__init__.py`.
3. Viết test kế thừa `ProviderContract`.

Không cần sửa phần text, pipeline hay audio.

### 3.4 Audio (`audio/ffmpeg.py`)

- `require_ffmpeg()`: báo `FFmpegMissing` nếu máy thiếu `ffmpeg` hoặc `ffprobe`.
- `probe_duration(path)`: đo thời lượng bằng ffprobe.
- `assemble(segments, out)`:
  1. Giải mã từng file sang PCM s16le, mono, 24 kHz.
  2. Ghi nối vào một file PCM tạm, chèn `pause_ms × 48` byte 0 để tạo khoảng lặng.
  3. Mã hoá một lần thành mp3 (`libmp3lame`, 64 kbps).
  4. Trả về thời lượng của file kết quả.

  Vì mọi chunk đều được đưa về PCM trước khi ghép, các đoạn nối liền mạch và không phụ thuộc định dạng gốc (mp3 hay wav).
- Lỗi của ffmpeg được đổi thành `RuntimeError`, kèm 500 ký tự cuối của stderr.

### 3.5 Pipeline (`pipeline.py`)

`convert()` là hàm đồng bộ, bên trong gọi `asyncio.run(_convert(...))`. Tham số dùng cho test và tuỳ chỉnh: `work_root`, `max_retries=3`, `backoff_s=1.0`, `sleep` (có thể truyền vào), `on_progress`.

**Luồng xử lý:**

```
require_ffmpeg
  → load_text → clean_text → split_paragraphs → chunk_paragraphs
  → work = .n2a/<sha16(cleaned)>/
  → với mỗi chunk speak=True (song song, Semaphore(concurrency)):
        nếu đã có trong cache → dùng lại
        ngược lại, thử tối đa 1 + max_retries lần:
            synthesize → ghi .part → kiểm tra độ phủ → đổi tên .part thành tên thật
  → có lỗi? → ChunkFailed(chunk lỗi đầu tiên theo thứ tự)
  → tạo danh sách segments (khoảng lặng của chunk break cộng vào chunk đọc trước nó)
  → assemble (chạy trong thread) → xoá work (trừ khi keep_work)
  → ConvertResult(output, duration_s, chunks_total, chunks_from_cache)
```

**Cache và chạy tiếp (resume):**
- Thư mục làm việc: `.n2a/<sha256(văn bản đã làm sạch)[:16]>/`.
- Tên file chunk: `{index:05d}-{sha16(provider.name + settings.cache_key_part() + chunk.text)}.{format}`.
- Chunk đã có file (không phải `.part`) thì được dùng lại.
- Đổi provider, giọng, tốc độ, âm lượng, cao độ hoặc nội dung chunk thì khoá đổi theo, nên chunk được đọc lại.
- Ghi vào `.part` rồi mới đổi tên. Nhờ vậy cache không bao giờ chứa file hỏng hoặc ghi dở.

**Retry:**
- Chờ theo hàm mũ trước mỗi lần thử lại: `backoff_s × 2^(lần−1)`, tức 1 s, 2 s, 4 s.
- `TransientProviderError` và `_CoverageError` thì thử lại.
- `PermanentProviderError` thì dừng chunk đó ngay.

**Kiểm tra độ phủ (phát hiện audio bị cụt):**
- `chars` = số ký tự chữ và số trong chunk. Chunk có `chars < 20` thì bỏ qua bước này.
- `expected = chars / (11.5 × rate)` giây. Hằng số 11.5 được đo thực tế với edge.
- Nếu `actual < 0.4 × expected`, hoặc ffprobe không đọc được file, thì coi là lỗi và thử lại.

**Chạy song song:** `asyncio.gather` chạy tất cả chunk; `Semaphore(concurrency)` giới hạn số lời gọi provider cùng lúc. Gọi ffprobe và ghép audio chạy qua `asyncio.to_thread`.

## 4. Nguyên tắc thiết kế

| Nguyên tắc | Cách thực hiện |
|---|---|
| Không bao giờ xuất file thiếu | Có bất kỳ chunk lỗi là dừng, không ghép; kiểm tra độ phủ bằng thời lượng audio |
| Chạy tiếp được sau lỗi hoặc Ctrl+C | Cache theo nội dung; ghi `.part` rồi mới đổi tên |
| Dễ thay provider | Protocol + registry; lỗi chỉ có hai loại transient/permanent |
| Test được khi không có mạng | `FakeProvider`; `sleep` truyền vào được; test mạng tách riêng bằng `-m network` |
| Lỗi thân thiện | Thông báo tiếng Việt, mã thoát rõ ràng |

## 5. Phụ thuộc và vận hành

- Thư viện Python: `edge-tts>=7.4,<8`; công cụ phát triển: `pytest>=8`. Build bằng hatchling, quản lý môi trường bằng `uv`.
- Phần mềm hệ thống: `ffmpeg` và `ffprobe`.
- Test: `uv run pytest` (chạy offline); `uv run pytest -m network` (gọi edge-tts thật).

## 6. Giới hạn đã biết

- edge-tts không phải API chính thức: cần có mạng và có thể bị giới hạn hoặc ngừng hoạt động bất cứ lúc nào.
- Chỉ nhận đầu vào `.txt` UTF-8. Tiêu đề chỉ được nhận diện theo mẫu "Chương N" hoặc theo vị trí đoạn đầu tiên.
- Hằng số tốc độ đọc 11.5 ký tự/giây được hiệu chỉnh cho edge. Provider khác có thể cần giá trị khác.
- Thư mục `.n2a/` được tạo trong thư mục đang chạy lệnh, không phải cạnh file đầu vào.

## Phụ lục: Chọn bản port edge-tts (giai đoạn 1a, 2026-11-30)

**Chọn `@andresaya/edge-tts` 1.9.1** (GPL-3.0-only, phụ thuộc `ws`, `commander`).

- Tổng hợp được `vi-VN-HoaiMyNeural` trên `ubuntu-latest` và `windows-latest` (workflow `Network tests`, chạy 2026-11-30), cùng kết quả 22.752 byte mp3.
- Dùng xác thực `Sec-MS-GEC`.
- Trả `SentenceBoundary` có `offset` và `duration` (đơn vị 100 ns), ví dụ `{"offset":500000,"duration":18625000,"text":"Xin chào các bạn."}`.
- Bản phát hành gần nhất: 2026-10-13.
- Đặt được rate/volume/pitch, liệt kê giọng (`getVoices`). Định dạng mặc định `audio-24khz-48kbitrate-mono-mp3`.
- Huỷ được giữa chừng bằng `AbortSignal` (đóng kết nối, ném `AbortError`); có timeout khi không nhận dữ liệu (mặc định 30 s).
- Lỗi có `code`: `HANDSHAKE`, `NETWORK`, `TIMEOUT`, `NO_AUDIO`, `REFUSED`, `INVALID_OPTION`, `VOICES`.

**Ứng viên bị loại:**

| Package | Lý do |
|---|---|
| `edge-tts-universal` 1.4.0 | Không huỷ được bằng `AbortSignal`; treo không trả kết quả khi thử trên Linux; bản phát hành cuối 2026-02 |
| `msedge-tts` 2.1.1 | Không huỷ được bằng `AbortSignal`; có preinstall `npx only-allow pnpm` |
| `@twn39/edgetts-js` 1.1.0 | Không huỷ được bằng `AbortSignal`; bản phát hành cuối 2026-01 |
| `node-edge-tts` 1.2.12 | Không huỷ được bằng `AbortSignal`; API chủ yếu ghi ra file |

**Dự phòng:** `msedge-tts` (còn được bảo trì, có `Sec-MS-GEC`). Thư viện chỉ được dùng trong `src/core/providers/edge.ts`, nên đổi thư viện chỉ cần sửa file đó.

## Phụ lục: ffmpeg đi kèm (giai đoạn 1a)

| Package | Phiên bản package | ffmpeg/ffprobe bên trong |
|---|---|---|
| `ffmpeg-static` | 5.3.0 (binary tag `b6.1.1`) | Linux: ffmpeg 7.0.2 (johnvansickle); Windows: ffmpeg 6.1.1 essentials (gyan.dev). Cả hai có `libmp3lame`, `libx264`, `aac`; test `ffmpeg.test.ts` kiểm tra trên cả hai OS |
| `ffprobe-static` | 3.1.0 | ffprobe 4.0.2 (binary có sẵn trong package, cho cả Windows) |

`ffmpeg-static` tải binary ở bước cài (`allowScripts` trong `package.json`), nên `npm ci` cần mạng.
