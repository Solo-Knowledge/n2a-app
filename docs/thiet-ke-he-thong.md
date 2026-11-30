# Tài liệu thiết kế hệ thống — n2a

> Phiên bản: 0.0.0 (giai đoạn 1a) · Cập nhật: 2026-11-30
> Xem thêm: [Tài liệu nghiệp vụ](nghiep-vu.md) · [Spec giai đoạn 1a](superpowers/specs/2026-11-30-n2a-phase-1a-design.md) · [Lộ trình](superpowers/specs/2026-11-30-n2a-roadmap-design.md)

## 1. Mục đích

n2a chuyển một file `.txt` tiếng Việt (UTF-8) thành một file `.mp3` duy nhất, đọc liền mạch, bằng dịch vụ TTS bên ngoài (mặc định: edge-tts). Viết bằng TypeScript, chạy trên Node 24, trên Linux và Windows. Giai đoạn 1a có lệnh dòng lệnh `n2a`; ứng dụng desktop (Electron) chưa có chức năng.

Bản Python (MVP) đã bị xoá khỏi `main`, code còn ở nhánh `backup`. Bản TS cho ra cùng danh sách chunk, cùng cách xử lý lỗi và cùng mã thoát, trừ các điểm ở mục 7.

## 2. Kiến trúc tổng quan

```
             ┌──────────────┐
  argv ────▶ │ cli/main.ts  │  parse tham số, đổi lỗi thành mã thoát; cli/index.ts bắt Ctrl+C
             └──────┬───────┘
                    │ convert(...)
             ┌──────▼────────────┐
             │ core/pipeline.ts  │  bộ điều phối (async, AbortSignal)
             └──┬────┬─────────┬─┘
     ┌──────────┘    │         └──────────┐
┌────▼─────┐   ┌─────▼──────┐   ┌─────────▼──────┐
│core/text │   │core/       │   │ core/media/    │
│ loader   │   │providers/  │   │  ffmpeg.ts     │
│paragraphs│   │ base, edge,│   │ tìm/probe/ghép │
│ chunker  │   │ fake, index│   └────────────────┘
└──────────┘   └────────────┘
```

Hướng phụ thuộc: `cli` → `core/pipeline` → (`core/text`, `core/providers/base`, `core/media`).

**Quy tắc ranh giới** (kiểm tra tự động bởi `src/boundaries/repo.test.ts`): `core` không import `electron` hay các thư mục khác; `cli` không import `electron` hay thư mục của app; thư viện edge-tts chỉ được import trong `src/core/providers/edge.ts`.

### Cấu trúc thư mục

| Đường dẫn | Vai trò |
|---|---|
| `src/cli/main.ts` | `run(argv, io, options)`: lệnh `convert`, `voices`, `--help`, `--version` |
| `src/cli/index.ts` | Điểm vào; Ctrl+C → `AbortController` |
| `src/core/pipeline.ts` | `convert()`: cache, chạy song song, retry, kiểm tra độ phủ, ghép |
| `src/core/text/loader.ts` | Đọc file, UTF-8 chặt, bỏ BOM |
| `src/core/text/paragraphs.ts` | Làm sạch văn bản, tách và phân loại đoạn |
| `src/core/text/chunker.ts` | Cắt và gộp đoạn thành chunk (đếm theo code point) |
| `src/core/providers/base.ts` | Hợp đồng `TTSProvider`, kiểu dữ liệu, lỗi, registry |
| `src/core/providers/index.ts` | Đăng ký các provider có sẵn; `getProvider`, `providerNames` |
| `src/core/providers/edge.ts` | Provider edge-tts (`@andresaya/edge-tts`) |
| `src/core/providers/fake.ts` | Provider giả cho test |
| `src/core/providers/contract.ts` | Bộ test chung cho mọi provider |
| `src/core/media/ffmpeg.ts` | Tìm ffmpeg/ffprobe, đo thời lượng, ghép audio |
| `src/core/limiter.ts` | Giới hạn số tác vụ chạy cùng lúc (chuyển slot trực tiếp cho tác vụ đang chờ) |
| `src/core/num.ts` | `roundHalfEven` (làm tròn như `round()` của Python) |
| `src/core/text/fixtures/golden/` | Văn bản mẫu và JSON golden sinh từ bản Python |
| `scripts/golden_from_python.py` | Sinh JSON golden; chỉ chạy được trên worktree của nhánh `backup` |
| `scripts/package-win.mjs` | Dựng thư mục chạy thử cho Windows |

Test nằm cạnh code (`*.test.ts`). Test gọi dịch vụ thật có đuôi `*.network.test.ts`.

## 3. Thành phần

### 3.1 CLI (`cli/main.ts`)

- `n2a convert INPUT [-o OUTPUT] [--provider edge] [--voice vi-VN-HoaiMyNeural] [--rate 1.0] [--concurrency 2] [--keep-work]`
- `n2a voices [--provider edge] [--lang vi]`: in ra các dòng `id<TAB>giới tính<TAB>tên`. `--lang ""` thì không lọc.
- `n2a`, `n2a --help`: in hướng dẫn (mã 0). `n2a --version`: in phiên bản.
- Parse tham số bằng `parseArgs` của Node. Lỗi parse (tuỳ chọn lạ, thiếu `INPUT`, `--rate abc`) in `Tham số không hợp lệ: <thông báo của parser>`, mã 2.
- Kiểm tra theo thứ tự: `rate > 0`, `concurrency ≥ 1`, provider tồn tại, tìm ffmpeg, rồi mới chuyển.
- Tiến độ trên stderr: `đoạn i/N`.
- Đường dẫn tương đối tính từ thư mục đang chạy lệnh. Dòng "Đã xong:" in đường dẫn đã chuẩn hoá như `Path` của Python (`./c1.mp3` → `c1.mp3`).

**Mã thoát:**

| Mã | Ý nghĩa | Lỗi tương ứng |
|---|---|---|
| 0 | Thành công | — |
| 1 | Lỗi khi đọc hoặc ghép audio | `ChunkFailed`, `ProviderError`, `FfmpegError`, lỗi hệ thống file |
| 2 | Lỗi đầu vào hoặc môi trường | `InputError` (cả `NothingToSpeak`), `FFmpegMissing`, tham số sai, provider không tồn tại |
| 130 | Người dùng ngắt (Ctrl+C) | Luôn là 130 khi đã ngắt, kể cả khi sau đó có lỗi khác |

Với mã 1 và 130, CLI in thêm "Chạy lại cùng lệnh để tiếp tục từ đoạn đã xong."

**Ctrl+C** (`cli/index.ts`): lần đầu huỷ `AbortSignal`: các lời gọi provider bị huỷ, tiến trình ffmpeg/ffprobe con bị kill, chương trình in "Đã dừng." và thoát 130. Lần thứ hai thoát ngay (130). Chạy được trong `cmd` và PowerShell.

### 3.2 Xử lý văn bản (`core/text/`)

**loader.** Đọc bytes, giải mã UTF-8 chặt (`TextDecoder` với `fatal: true`; byte sai là lỗi, không thay bằng `�`), bỏ một BOM ở đầu. Lỗi đổi thành `InputError` tiếng Việt.

**paragraphs.** Như bản Python, với regex Unicode (cờ `u`):
- `cleanText`: NFC; `\r\n`/`\r` → `\n`; bỏ ký tự `\p{Cc}`/`\p{Cf}` (trừ `\n`, `\t`); gộp `[ \t]+`; trim từng dòng.
- `splitParagraphs`: tách theo dòng trống; nối dòng khi dòng trước chưa hết câu và dòng sau bắt đầu bằng `\p{Lowercase}` (khớp `str.islower()` của Python; `\p{Ll}` sẽ bỏ sót ª, º, ⅰ, ⓐ, ʰ).
- Phân loại: `break` (không có `[\p{L}\p{N}]`), `heading` (đoạn đầu hoặc khớp `/^chương\s+\p{Nd}+/iu`), `text`.

**chunker.** `chunkParagraphs(paragraphs, maxChars) → Chunk[]` với `Chunk { index, text, speak, pauseAfterMs }`. Quy tắc cắt và khoảng lặng giữ nguyên như MVP (xem [nghiệp vụ](nghiep-vu.md), BR-05). **Mọi phép đo độ dài, cắt chuỗi và tìm vị trí đều theo code point**, nên cắt cứng không bao giờ tách đôi một emoji hay ký tự ngoài BMP.

| Trường hợp | `pauseAfterMs` |
|---|---|
| Cuối một chunk đoạn văn | 600 |
| Cuối tiêu đề | 1500 |
| Mảnh giữa của một đoạn bị cắt | 0 |
| `break` (`speak=false`) | 1500 |

### 3.3 Provider (`core/providers/`)

```ts
interface TTSProvider {
  readonly name: string;
  readonly maxChunkChars: number;
  synthesize(text: string, settings: SynthesisSettings, signal?: AbortSignal): Promise<AudioChunk>;
  listVoices(language?: string): Promise<Voice[]>;
}
```

- `SynthesisSettings { voice, rate, volume, pitch }`; `cacheKeyPart(settings)` cho khoá cache.
- `AudioChunk { data, format: "mp3" | "wav", sampleRate }`; `Voice { id, name, language, gender }`.
- Lỗi: `ProviderError` (gốc), `TransientProviderError` (thử lại), `PermanentProviderError` (không thử lại).
- Registry: `registerProvider(name, factory)`; dùng qua `providers/index.ts`, nơi đăng ký `edge` và `fake`.

**EdgeProvider (`edge.ts`):**
- `maxChunkChars = 1000`; trả về mp3 24 kHz (`audio-24khz-48kbitrate-mono-mp3`).
- `rate`/`volume` → `±N%`, `pitch` → `±NHz` (làm tròn như Python).
- Thư viện được bọc sau `EdgeTransport` (`stream` trả sự kiện `audio` và `sentence` với offset/duration theo ms), nên test thay được transport mà không cần mạng.
- **Hạn chót tổng 60 giây cho mỗi lời gọi** (`timeoutMs` đổi được). Hết hạn thì kết nối bị huỷ và ra `TransientProviderError`. Người dùng huỷ (Ctrl+C) thì ra `AbortError`, không phải lỗi tạm thời.
- Đổi lỗi:
  - Cố định: giọng sai định dạng (kiểm tra trước khi gửi), lỗi `EdgeTTSError` mã `REFUSED`, `INVALID_OPTION`, `EdgeProtocolError`, `RangeError`.
  - Tạm thời: mọi lỗi khác (mạng, `HANDSHAKE`, `TIMEOUT`, `NO_AUDIO`, HTTP 429…), và trường hợp không nhận được byte audio nào.

**FakeProvider (`fake.ts`):** WAV 16 kHz im lặng, dài (số code point ÷ 14 ÷ rate) giây. Cấu hình `failures`, `truncate` (còn 10%), `onCall`; ghi mọi lần gọi vào `calls`; tôn trọng `AbortSignal`.

**Thêm provider mới:** tạo `providers/<ten>.ts` cài `TTSProvider`, đổi lỗi thư viện sang hai loại chung; đăng ký trong `providers/index.ts`; gọi `providerContract(...)` trong test. Thêm tên package vào `src/boundaries/scan.ts` nếu cần giữ nó trong một file.

### 3.4 Audio (`core/media/ffmpeg.ts`)

- `resolveFfmpeg()`: với mỗi công cụ, thứ tự tìm là biến môi trường `N2A_FFMPEG`/`N2A_FFPROBE` (phải tồn tại) → cạnh file chạy (gói Windows) → binary đi kèm từ `ffmpeg-static`/`ffprobe-static` → `PATH`. Không có thì `FFmpegMissing`.
- `probeDuration(tools, path)`: đo bằng ffprobe.
- `assemble(tools, segments, output)`:
  1. Giải mã từng file sang PCM s16le, mono, 24 kHz, ghi nối vào file tạm; chèn `pauseMs × 48` byte 0.
  2. Mã hoá một lần (`libmp3lame`, 64 kbps) vào **`<tên>.part.mp3`** cạnh file đích, xong mới đổi tên. Lỗi hoặc bị ngắt thì xoá file tạm; không bao giờ có file `.mp3` cụt mang tên thật.
  3. Trả về thời lượng file kết quả.
- Tiến trình con chạy bằng `spawn` với mảng tham số (không qua shell), nhận `AbortSignal` để bị kill khi huỷ.
- Lỗi của ffmpeg là `FfmpegError` kèm 500 ký tự cuối của stderr.

### 3.5 Pipeline (`core/pipeline.ts`)

`convert(input, output, provider, settings, options)` là hàm async. Tuỳ chọn: `tools`, `cwd`, `workRoot`, `keepWork`, `concurrency` (2), `maxRetries` (3), `backoffMs` (1000), `sleep`, `onProgress`, `signal`.

```
loadText → cleanText → splitParagraphs → chunkParagraphs
  → work = <cwd>/.n2a/<sha256(văn bản sạch)[:16]>/
  → mỗi chunk speak=true (song song, giới hạn concurrency):
        đã có trong cache → dùng lại
        ngược lại thử tối đa 1 + maxRetries lần:
            synthesize → ghi .part → kiểm tra độ phủ → đổi tên thành file thật
  → chờ mọi chunk xong; đã huỷ → AbortError
  → có lỗi → ChunkFailed (chunk lỗi đầu tiên theo thứ tự)
  → segments (khoảng lặng của break cộng vào chunk đọc trước nó)
  → assemble → xoá work (trừ khi keepWork)
```

**Cache:** tên file chunk `{index:05d}-{sha256(provider \0 cacheKeyPart \0 text)[:16]}.{format}`. File đuôi `.part` không bao giờ được coi là cache. Định dạng khoá khác bản Python, nên cache `.n2a/` cũ bị bỏ qua.

**Retry:** chờ `backoffMs × 2^(lần−1)` (1 s, 2 s, 4 s). Lỗi tạm thời và lỗi độ phủ thì thử lại; lỗi cố định thì dừng chunk đó; huỷ thì dừng tất cả ngay.

**Kiểm tra độ phủ:** `chars` = số ký tự chữ và số; bỏ qua khi `chars < 20`. `expected = chars / (11.5 × rate)`; `actual < 0.4 × expected` hoặc ffprobe không đọc được thì thử lại. Hằng số 11,5 đo lại với chương mẫu ngày 2026-11-30 (9.081 ký tự, khoảng 781 giây lời đọc ≈ 11,6).

## 4. Nguyên tắc thiết kế

| Nguyên tắc | Cách thực hiện |
|---|---|
| Không bao giờ xuất file thiếu | Có chunk lỗi là không ghép; kiểm tra độ phủ; mp3 ghi qua `.part.mp3` |
| Chạy tiếp được sau lỗi hoặc Ctrl+C | Cache theo nội dung; ghi `.part` rồi mới đổi tên; `AbortSignal` xuyên suốt |
| Dễ thay provider | Interface + registry; hai loại lỗi; thư viện chỉ ở một file |
| Test được khi không có mạng | `FakeProvider`, `EdgeTransport` thay được, `sleep` truyền vào được; test mạng tách riêng |
| Lỗi thân thiện | Thông báo tiếng Việt, mã thoát rõ ràng |

## 5. Phụ thuộc, build và vận hành

- Runtime: `@andresaya/edge-tts`, `ffmpeg-static`, `ffprobe-static`. `ffmpeg-static` tải binary khi cài, nên `npm ci` cần mạng.
- Build CLI: esbuild gộp thành một file ESM `dist/cli/n2a.js` (có shebang; `package.json` khai báo `bin: n2a`). `ffmpeg-static`/`ffprobe-static` không bị gộp, được tìm lúc chạy.
- Test: `npm test` (offline, gồm golden và test ranh giới); `npm run test:network` (gọi edge-tts thật; workflow chạy tay `Network tests` trên Linux và Windows). Kiểm tra đầy đủ: `npm run check`.
- Windows: `npm run package:win` dựng `dist/n2a-windows/` gồm `n2a.exe`, `ffmpeg.exe`, `ffprobe.exe`. `n2a.exe` là Node SEA: `node.exe` của Windows với bundle CommonJS của CLI được nhúng bằng `postject`, nên người dùng không cần cài Node. CLI tìm `ffmpeg.exe`/`ffprobe.exe` cạnh file chạy (`resolveFfmpeg({ exeDir })`, sau biến môi trường, trước bản `ffmpeg-static`). CI dựng và thử gói này khi push vào `main` hoặc chạy tay (artifact `n2a-windows`). Từ WSL: `npm run package:win -- --node <node.exe> --ffmpeg <ffmpeg.exe>`. File chưa được ký số (Authenticode của `node.exe` bị mất khi nhúng), nên SmartScreen có thể cảnh báo.
- Parity với Python: `scripts/golden_from_python.py` chạy trên worktree của `backup` để sinh JSON golden; test TS so khớp tuyệt đối. Đặt `N2A_GOLDEN_DIR` để so một thư mục khác (ví dụ chương thật không commit).

## 6. Giới hạn đã biết

- edge-tts không phải API chính thức: cần mạng, có thể bị giới hạn (HTTP 429) hoặc ngừng hoạt động.
- Chỉ nhận `.txt` UTF-8. Tiêu đề chỉ nhận theo mẫu "Chương N" hoặc đoạn đầu tiên.
- Hằng số 11,5 ký tự/giây hiệu chỉnh cho edge.
- Thư mục `.n2a/` nằm trong thư mục đang chạy lệnh.
- `n2a.exe` chưa ký số: SmartScreen có thể cảnh báo lần chạy đầu.

## 7. Điểm khác bản Python có chủ ý

| Điểm | Python | TS | Lý do |
|---|---|---|---|
| Ghi file kết quả | Ghi thẳng vào file đích | Qua `<tên>.part.mp3` rồi đổi tên | BR-02: ngắt lúc mã hoá không để lại mp3 cụt |
| Thông báo `FFmpegMissing` | Gợi ý `sudo apt install ffmpeg` | Gợi ý biến môi trường và `PATH` | ffmpeg đã đi kèm |
| Thông báo lỗi parse tham số | Của argparse | `Tham số không hợp lệ: <thông báo của parseArgs>` (vẫn mã 2) | Không cần giống từng chữ |
| `n2a` không tham số | Lỗi argparse, mã 2 | In hướng dẫn, mã 0 | Giữ hành vi giai đoạn 0 |
| Timeout lời gọi edge | Do thư viện Python | Hạn chót tổng 60 s mỗi lời gọi | Bản port TS không có sẵn |
| Ctrl+C trùng lúc ffmpeg lỗi | Có thể ra 1 | Luôn ra 130 | Hành vi rõ ràng |
| Định dạng khoá cache | `repr(float)` | JSON `[voice, rate, volume, pitch]` | Không cần tương thích cache |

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
