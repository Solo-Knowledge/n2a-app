# Tài liệu thiết kế hệ thống — n2a

> Phiên bản: 0.0.0 (giai đoạn 2) · Cập nhật: 2026-11-30
> Xem thêm: [Tài liệu nghiệp vụ](nghiep-vu.md) · [Roadmap](ROADMAP.md)
>
> **[2026-12-13]** Tài liệu mô tả code hiện tại. CLI đã bị xoá ở giai đoạn 4 (mục 3.1 cũ về CLI đã bỏ, các mục 3.x đánh số lại). Từ giai đoạn 5 ([spec](superpowers/specs/2026-12-13-giai-doan-5-audio-theo-chuong-design.md)) mỗi chương ra `.mp3` + `.srt` thay cho `.mp4`, truyện không còn nền video, và thư viện tạo trước giai đoạn 5 (schema 1–8) không mở được nữa.

## 1. Mục đích

n2a chuyển một file `.txt` tiếng Việt (UTF-8) thành một file audio `.mp3` kèm phụ đề `.srt`, đọc liền mạch, bằng dịch vụ TTS bên ngoài (mặc định: edge-tts; ngoài ra các gateway tương thích OpenAI mà người dùng tự khai báo trong app). Viết bằng TypeScript, chạy trên Node 24, trên Linux và Windows. Giao diện là ứng dụng desktop (Electron); không còn lệnh dòng lệnh.

Bản Python (MVP) đã bị xoá khỏi `main`, code còn ở nhánh `backup`. Bản TS cho ra cùng danh sách chunk, cùng cách xử lý lỗi, trừ các điểm ở mục 7.

## 2. Kiến trúc tổng quan

```
             ┌──────────────┐
  app ─────▶ │ core/library │  thư viện, job, hàng chờ (mục 8)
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

Hướng phụ thuộc: `core/library` → `core/pipeline` → (`core/text`, `core/providers/base`, `core/media`).

**Quy tắc ranh giới** (kiểm tra tự động bởi `src/boundaries/repo.test.ts`): `core` không import `electron` hay các thư mục khác; thư viện edge-tts chỉ được import trong `src/core/providers/edge.ts`.

### Cấu trúc thư mục

| Đường dẫn | Vai trò |
|---|---|
| `src/core/pipeline.ts` | `convert()`: cache, chạy song song, retry, kiểm tra độ phủ, ghép |
| `src/core/text/loader.ts` | Đọc file, UTF-8 chặt, bỏ BOM |
| `src/core/text/paragraphs.ts` | Làm sạch văn bản, tách và phân loại đoạn |
| `src/core/text/normalize.ts` | Chuẩn hoá đoạn trước khi gửi đọc: bỏ dòng chỉ có dấu chấm, nối dòng kết thúc bằng `:` với đoạn sau (mỗi bước có công tắc, nhận qua `autoSpeech`) |
| `src/core/text/speech.ts` | Bản gửi TTS: bản tự động, gộp với phần sửa tay ([spec](superpowers/specs/2026-12-28-ban-doc-tts-design.md)); renderer dùng chung |
| `src/core/text/explain.ts` | Lý do từng dòng của bản tự động (`traceSpeech`) và các đoạn bị bỏ; dùng lại đúng các hàm thật, rơi về `autoSpeech` nếu hai bên lệch; thuần, renderer dùng chung |
| `src/core/media/pauses.ts` | Tìm và rút khoảng im trong PCM của một lượt đọc, trả bảng dời mốc cho phụ đề; thuần ([spec](superpowers/specs/2026-12-29-khoang-nghi-design.md)) |
| `src/core/providers/pauses.ts` | Mức nghỉ theo provider trong khoá `pauses` của `config.json`: mặc định, đọc, ghi |
| `src/core/providers/limits.ts` | Kiểu `TtsLimit`, mặc định (2 đoạn cùng lúc, còn lại trống) và `maxParallel` (Edge 8, còn lại 32); thuần, renderer dùng được ([spec](superpowers/specs/2027-01-02-gioi-han-tts-design.md)) |
| `src/core/providers/limits-config.ts` | Giới hạn theo provider trong khoá `ttsLimits` của `config.json`: đọc, ghi (chỉ lưu số người dùng đặt; đặt về mặc định thì xoá khoá) |
| `src/core/providers/rate-gate.ts` | `TtsGate`: chờ tới lượt gửi theo ba ô giây/phút/giờ, nhớ 60 phút gần nhất của mỗi provider trong `tts-history.json` (thư mục cấu hình) |
| `src/renderer/src/TtsLimitRow.tsx` | Hàng bốn ô giới hạn dưới mỗi provider TTS trong Cài đặt |
| `src/renderer/src/PauseDialog.tsx` | Hộp thoại "Khoảng nghỉ" trong Cài đặt |
| `src/core/text/rules.ts` | Quy tắc làm sạch (cắt, chữ che, thay) ở bốn cấp Chung → Nguồn → Giọng đọc → Truyện, thay từ trong một lượt, công tắc cách đọc `RuleSet.reading`, `applyRules`, `findIssues`; thuần, renderer dùng chung ([spec](superpowers/specs/2026-12-29-lam-sach-van-ban-design.md), [cấu hình chung](superpowers/specs/2026-12-29-cau-hinh-chung-normalize-design.md)) |
| `src/renderer/src/speech-notes.ts` | Chú thích của màn hình so sánh bản đọc (`speechNotes`: tự động, sửa tay, không đọc); thuần, có test. Vẽ trong `speech-merge.ts`, giữ hai cột thẳng hàng bằng `PadWidget` ở cột trái |
| `src/core/text/builtin-rules.ts` | Bảng có sẵn (watermark, cụm chữ che) và `BUILTIN_RULES_VERSION` |
| `src/core/library/text-rules.ts` | Bộ quy tắc và công tắc hiệu lực của truyện (`effectiveRules`, `inheritedRules`), công tắc chung và của truyện, tắt quy tắc kế thừa (`setRuleOff`), quét chương (`scan_key`, `rules_hash`, `text_issues`), API danh sách duyệt, `textConfigView` và `textImpact` cho Cài đặt |
| `src/renderer/src/CleanDialog.tsx` | Hộp "Làm sạch": tab "Cần xem", tab "Quy tắc" (công tắc của truyện, quy tắc riêng, kế thừa với Ghi đè/Tắt, đã tắt, đã bỏ qua) và tab "AI đề xuất" |
| `src/core/text/candidates.ts` | Gom cụm đáng ngờ của một truyện để AI xét (`CandidateCollector`): chỗ đã đánh dấu ở tab "Cần xem", từ không phải âm tiết tiếng Việt, viết tắt, ký hiệu, dòng lặp ở từ 5 chương; chỉ trên phần văn bản một quy tắc mới của truyện còn đổi được (`openText`); thuần ([spec](superpowers/specs/2026-12-30-ai-de-xuat-quy-tac-design.md)) |
| `src/core/text/syllable.ts` | `isVietnameseSyllable`: âm đầu + vần + thanh, nhận cả hai kiểu đặt dấu (`hoà` / `hòa`); thuần |
| `src/core/ai/proposals.ts` | Lời nhắn đề xuất quy tắc (`proposalPrompt`, dòng đầu `PROPOSAL_MARK`) và đọc câu trả lời JSON theo số (`parseProposals`) |
| `src/core/library/rule-proposals.ts` | `findCandidates` (quét, không gọi AI), `reviewCandidates` (một lượt gọi, lưu ngay), `proposalsView`, `addProposals` (cả hoặc không), `dismissProposals`, `resetProposals` |
| `src/renderer/src/ProposalsTab.tsx` | Tab "AI đề xuất" của hộp "Làm sạch" (`useProposals` giữ lần chạy và chữ đang sửa) |
| `scripts/e2e/flows/proposals.mjs` | E2e đề xuất quy tắc với provider giả: tìm, sửa, bỏ chọn, thêm, kiểm `.srt`, mở lại, bỏ qua, huỷ giữa hai lượt gọi |
| `src/renderer/src/TextRulesSettings.tsx` | Cài đặt > "Chuẩn hoá văn bản": năm công tắc chung và quy tắc của cấp Chung, từng nguồn, từng giọng đọc (kể cả provider đã xoá mà còn quy tắc); hỏi lại kèm số truyện áp dụng |
| `src/renderer/src/RuleBlock.tsx` | Danh sách quy tắc của một cấp và ô "Thêm", dùng chung cho Cài đặt và hộp "Làm sạch" |
| `scripts/e2e/flows/text-config.mjs` | E2e cấu hình chung: quy tắc Chung tới hai truyện, một truyện ghi đè, kiểm `.srt`, công tắc `dots` chung và của truyện |
| `scripts/e2e/lib/truyenhh-server.mjs` | Server giả truyenhh.com dùng chung cho các flow e2e (`chapterHtml` sửa trang chương) |
| `scripts/e2e/lib/metruyenchu-server.mjs` | Server giả metruyenchu.com.vn cho flow `discover-metruyenchu` (`setState({ chapters })`: số chương ở trang truyện; chương cuối đòi mã, chương 3 rỗng) |
| `src/core/text/chunker.ts` | Cắt và gộp đoạn thành chunk (đếm theo code point) |
| `src/core/providers/base.ts` | Hợp đồng `TTSProvider`, kiểu dữ liệu, lỗi, registry |
| `src/core/providers/index.ts` | Đăng ký các provider có sẵn; `getProvider`, `providerNames` |
| `src/core/providers/edge.ts` | Provider edge-tts (`@andresaya/edge-tts`) |
| `src/core/providers/fake.ts` | Provider giả cho test |
| `src/core/providers/contract.ts` | Bộ test chung cho mọi provider |
| `src/core/media/ffmpeg.ts` | Tìm ffmpeg/ffprobe, đo thời lượng, ghép và mã hoá audio |
| `src/main/window-policy.ts` | Cửa sổ chính chỉ được ở trang của chính nó (`isAllowedNavigation`), không mở cửa sổ mới |
| `src/main/app-menu.ts` | Menu tiếng Việt dạng dữ liệu (`appMenu({ packaged })`; bản đóng gói không có Tải lại và DevTools) |
| `src/main/queue-notify.ts` | Khi nào hiện thông báo hệ thống (chỉ khi cửa sổ ẩn hoặc thu nhỏ): hàng chờ dừng vì dịch vụ chặn, hàng chờ xong, tiến trình nền lỗi lặp |
| `src/main/worker-exit.ts` | Phân loại lỗi của tiến trình nền: khoá bị tiến trình khác giữ là "busy", không tính vào `loi-worker` |
| `src/core/limiter.ts` | Giới hạn số tác vụ chạy cùng lúc (chuyển slot trực tiếp cho tác vụ đang chờ) |
| `src/core/num.ts` | `roundHalfEven` (làm tròn như `round()` của Python) |
| `src/core/text/fixtures/golden/` | Văn bản mẫu và JSON golden sinh từ bản Python |
| `scripts/golden_from_python.py` | Sinh JSON golden; chỉ chạy được trên worktree của nhánh `backup` |
| `scripts/package-installer.mjs` | Dựng bộ cài Windows (electron-builder) |
| `scripts/build-e2e-tools.mjs` | Gộp `scripts/e2e/lib/lib-tools.ts` (module test gọi thẳng `core/library`, không phải CLI) cho smoke và e2e |

Test nằm cạnh code (`*.test.ts`). Test gọi dịch vụ thật có đuôi `*.network.test.ts`.

## 3. Thành phần

### 3.1 Xử lý văn bản (`core/text/`)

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

### 3.2 Provider (`core/providers/`)

```ts
interface TTSProvider {
  readonly name: string;
  readonly maxChunkChars: number;
  synthesize(text: string, settings: SynthesisSettings, signal?: AbortSignal): Promise<AudioChunk>;
  listVoices(language?: string): Promise<Voice[]>;
}
```

- `SynthesisSettings { voice, rate, volume, pitch }`; `cacheKeyPart(settings)` cho khoá cache.
- `AudioChunk { data, format: "mp3" | "wav", sampleRate, sentences? }`; `sentences` là `{ text, offsetMs, durationMs }[]` tương đối với đầu audio của chunk, có thể thiếu/`null`/rỗng (khi đó pipeline tự chia câu); `Voice { id, name, language, gender }`.
- Lỗi: `ProviderError` (gốc), `TransientProviderError` (thử lại), `PermanentProviderError` (không thử lại).
- `TTSProvider.cacheTag?`: phần thêm vào khoá cache chunk (băm `baseUrl`/`model`/`extra` của provider custom). Edge không có, nên khoá cũ của Edge giữ nguyên.
- Registry (`base.ts`) chỉ còn provider có code riêng: `registerProvider({ name, label, hidden? }, factory)`, `builtinProviders()` (Edge), `createBuiltin`, `isBuiltinProvider`. `providers/index.ts` đăng ký `edge` và `fake` (`hidden`).
- `getProvider(id, env)`: `edge`/`fake` lấy từ registry; id khác thì đọc `providers[id]` trong `config.json` **mỗi lần gọi** và dựng `OpenAICompatibleTTS` khi `kind` là `tts`. Không có mục: `UnknownProviderError` "Provider '<id>' không còn tồn tại. Hãy chọn giọng khác cho truyện."; mục khác loại: `UnknownProviderError`. `N2A_PROVIDER` có giá trị và khác `id` thì provider đó đóng vai (với provider custom chỉ thay `synthesize`/`testConnection`, danh sách giọng vẫn là giọng đã cấu hình). `ttsFromConfig(cfg)` làm như vậy cho bản nháp chưa lưu. `getImageGenerator(id, env)` / `imageGeneratorFromConfig(cfg)` tương tự cho `kind: "image"` (`N2A_PROVIDER=fake` → `FakeImageGenerator`). `testProvider` gọi `testConnection()` nếu provider có, không thì `listVoices("vi")`.

**EdgeProvider (`edge.ts`):**
- `maxChunkChars = 1000`; trả về mp3 24 kHz kèm `sentences` lấy từ `SentenceBoundary` (đổi đơn vị 100 ns sang ms) (`audio-24khz-48kbitrate-mono-mp3`).
- `rate`/`volume` → `±N%`, `pitch` → `±NHz` (làm tròn như Python).
- Thư viện được bọc sau `EdgeTransport` (`stream` trả sự kiện `audio` và `sentence` với offset/duration theo ms), nên test thay được transport mà không cần mạng.
- **Hạn chót tổng 60 giây cho mỗi lời gọi** (`timeoutMs` đổi được). Hết hạn thì kết nối bị huỷ và ra `TransientProviderError`. Người dùng huỷ thì ra `AbortError`, không phải lỗi tạm thời.
- Đổi lỗi:
  - Cố định: giọng sai định dạng (kiểm tra trước khi gửi), lỗi `EdgeTTSError` mã `REFUSED`, `INVALID_OPTION`, `EdgeProtocolError`, `RangeError`.
  - Tạm thời: mọi lỗi khác (mạng, `HANDSHAKE`, `TIMEOUT`, `NO_AUDIO`, HTTP 429…), và trường hợp không nhận được byte audio nào.

**FakeProvider (`fake.ts`):** WAV 16 kHz im lặng, dài (số code point ÷ 14 ÷ rate) giây. Cấu hình `failures`, `truncate` (còn 10%), `sentences` (mặc định bật: trả mốc theo câu, chia theo số code point), `misalign` (trả `text` lệch để test căn chỉnh thất bại), `onCall`; ghi mọi lần gọi vào `calls`; tôn trọng `AbortSignal`.

**Provider custom TTS (`openai-compatible.ts`, `OpenAICompatibleTTS`):** gọi `POST {baseUrl}/audio/speech` bằng `fetch` qua `providers/http.ts` (`requestBytes`, `requestJson`: hạn chót tổng 120 giây; 401/403 → cố định "key không hợp lệ hoặc không có quyền"; 4xx khác → cố định kèm tối đa 200 ký tự nội dung lỗi, lỗi mang `status` (`HttpStatusError`); 408, 429, 5xx, lỗi `fetch` và JSON hỏng → tạm thời; `AbortError` ném lại nguyên).
- Body `{ response_format: "mp3", ...extra, model, input }`, thêm `voice` khi giọng khác `*` và `speed` (kẹp 0,25–4) khi `rate ≠ 1`. Header `Authorization: Bearer <key>` chỉ khi key không rỗng.
- Định dạng nhận theo nội dung (`RIFF` → wav; ID3 hoặc frame sync → mp3; khác → lỗi cố định "Gateway trả về định dạng audio không hỗ trợ (chỉ nhận mp3/wav)").
- Giọng = danh sách người dùng nhập, mọi giọng `language: "vi"`; danh sách rỗng = một giọng `*` ("Giọng mặc định của model"). `maxChunkChars` từ cấu hình (200–10000, mặc định 4000). Không có mốc thời gian câu. `testConnection` đọc thử "Xin chào." bằng giọng đầu tiên.

**Provider custom ảnh (`openai-compatible-image.ts`, `OpenAICompatibleImage`, interface `ImageGenerator` trong `image-base.ts`):** `generate(prompt, signal)` gọi `POST {baseUrl}/images/generations` với `{ ...extra, model, prompt, n: 1 }`, **không bao giờ tự thử lại** (một lần thử lại có thể bị tính tiền thêm một ảnh), hạn chót 120 giây; đọc `data[0].b64_json`, hoặc tải `data[0].url` trong cùng lời gọi (không gửi key, thử lại 1 lần khi lỗi tạm thời, tối đa 20 MB); định dạng (png/jpeg/webp) nhận theo nội dung. `testConnection` gọi `GET {baseUrl}/models`; 404/405 vẫn coi là kết nối được và trả `note`. Màn Cài đặt dùng nó (Kiểm tra kết nối, Tạo ảnh thử), và `src/core/ai` gói nó cho ảnh bìa (xem dưới).

**Provider custom văn bản (`openai-compatible-text.ts`, `OpenAICompatibleText`, interface `TextGenerator` trong `text-base.ts`):** `complete(prompt, signal)` gọi `POST {baseUrl}/chat/completions` với `{ ...extra, model, messages: [{ role: "user", content: prompt }], stream: false }` (khoá cấm trong `extra`: `model`, `messages`, `stream`), đọc `choices[0].message.content` (chuỗi, hoặc nối các phần `type: "text"`), bỏ khối `<think>…</think>` ở đầu; rỗng → `PermanentProviderError`. Không tự thử lại (việc đó là `withSafeRetry` của `core/ai`). `testConnection` như provider ảnh. `getTextGenerator(id, env)` / `textGeneratorFromConfig(cfg)` (`N2A_PROVIDER=fake` → `FakeTextGenerator`).

**Chọn provider cho tính năng AI (`config.ts`, khoá cấp cao `ai` của `config.json`):** `ai.coverImage` / `ai.summaryText` giữ id provider (`setAiChoice(slot, id)` từ chối id không tồn tại hoặc sai loại). `pickAiProvider(slot)`: lựa chọn đã lưu nếu còn là provider đúng loại, không thì provider duy nhất của loại đó, còn lại `{ id: null, reason: "none" | "many" }`; không bao giờ tự ghi. `removeCustomProvider` bỏ luôn lựa chọn trỏ tới provider đó trong cùng một lần ghi. `api.providers()` trả `usedFor` theo đúng hàm này.

**Xuất / nhập cài đặt (`core/providers/transfer.ts`, `core/library/settings-transfer.ts`):** file JSON `n2a-settings` (version 1, tối đa 1 MiB và 200 provider) chứa `providers.<id>` (không `apiKey`, chỉ `hadKey`), `ai` và `defaults` (giọng mặc định, tốc độ, `auto_job`); không chứa `library`, khóa lạ, trạng thái chạy hay giọng riêng từng truyện. Nhập là hai pha: `parseSettingsFile` + `planSettingsImport` (không ghi, trả Thêm / Cập nhật / Không đổi kèm cảnh báo), rồi `applySettingsImport` ghi `providers` + `ai` bằng một lần `updateUserConfig`, sau đó `setDefaults` / `setSettings` (lỗi ở bước sau chỉ thành cảnh báo, không hoàn tác bước đầu). Id giữ nguyên; entry sai thuộc `kind` biết thì từ chối cả file, `kind` lạ thì bỏ qua có cảnh báo; cập nhật giữ `apiKey` chỉ khi `baseUrl` không đổi. Ở app, `api.ts` giữ token + băm văn bản file giữa xem trước và áp dụng; hộp thoại chọn file chạy ở main.

**`core/ai` nối với provider custom (`src/core/ai/index.ts`, `gateway.ts`):** `getImageProvider(env)` / `getTextProvider(env)` trả bản giả khi `N2A_PROVIDER=fake` (xét trước khi đọc cấu hình); không thì `resolveImage` / `resolveText` gọi `pickAiProvider`, gói `ImageGenerator` thành `GatewayImageProvider` (`count` lần gọi tuần tự, không thử lại, không gọi bù; lỗi ở lần đầu thì ném, lỗi sau đó thì trả các ảnh đã có) và `TextGenerator` thành `GatewayTextProvider`. Không có provider, nhiều mà chưa chọn, hoặc provider biến mất (`UnknownProviderError`) → `AiNotConfigured`. `core/ai` được import `core/providers`; chiều ngược lại bị `src/boundaries/scan.ts` cấm. Ảnh WebP được `Library.storeCoverImage` đổi sang PNG bằng `webpToPng` (`media/ffmpeg.ts`) trước `probeImage`.

**Đề xuất quy tắc bằng AI (`core/library/rule-proposals.ts`, [spec](superpowers/specs/2026-12-30-ai-de-xuat-quy-tac-design.md)):** `findCandidates` đọc mọi chương đã có văn bản (bỏ chương có file không khớp `text_hash`), nhường vòng lặp sự kiện sau mỗi chương, huỷ được; `CandidateCollector` (`core/text/candidates.ts`) chỉ gom trên `openText`, tức văn bản sau cắt và chữ che, với chỗ quy tắc "thay" hiện có đã lấy bị che đi, nên chỗ quy tắc hiện có đã xử lý không bị gom. Kết quả kiểm âm tiết được nhớ (tối đa 100.000 từ), vì một truyện lặp lại vài nghìn từ. Mỗi lần chạy xét tối đa 300 cụm chưa xét, chia 60 cụm một lượt gọi; app giữ danh sách đã quét trong main (`api.ts`, theo thư viện và truyện) cho các lần `proposeNext`, và bỏ lô ra khỏi danh sách trước khi gọi, nên lượt lỗi hay bị huỷ không bị gửi lại trong cùng lần chạy. Lời nhắn gồm tên truyện, các cụm đánh số kèm tối đa 3 câu trích, và các cách đọc đã biết; **AI chỉ trả lời theo số**, nên đề xuất nào cũng là một cụm app đã tìm thấy. `reviewCandidates` kiểm từng câu trả lời theo bộ quy tắc lúc đó (`planRule`: phải qua kiểm tra khi thêm quy tắc và đổi được câu trích đầu; "cắt" chỉ cho dòng lặp và cụm có thể là watermark), rồi ghi vào `text_proposals` trong một giao dịch trước khi trả về. Lỗi của provider đi qua `completeText(…, { hideDetail: true })` thành một câu cố định (kèm mã HTTP nếu có), vì lời báo lỗi của provider có thể lặp lại lời nhắn; log vận hành chỉ có tên lệnh và thời gian. `N2A_PROVIDER=fake`: `FakeTextProvider` nhận lời nhắn bắt đầu bằng `PROPOSAL_MARK` và trả lời theo loại cụm.

**Cài đặt chung (`src/main/general.ts`):** khởi động khi mở máy (mục `n2a` trong khoá Run của Windows, mở app với `--hidden` nên chỉ hiện ở khay) và thu nhỏ xuống khay khi đóng cửa sổ (`closeToTray` trong `config.json`, mặc định bật). Hai cài đặt thuộc về từng máy, không nằm trong file xuất cài đặt.

**Tự cập nhật (`src/main/updater.ts`, `src/main/update-backend.ts`):** `Updates` là máy trạng thái không phụ thuộc Electron (kiểm, tải, sẵn sàng, cài), mọi việc thật đi qua `UpdatesDeps`; `electronBackend()` bọc `electron-updater` và chỉ dựng cho bản đã cài trên Windows (bản portable chỉ mở trang tải). Nguồn là bản phát hành GitHub (`latest.yml`). Trước khi chạy bộ cài, `beforeInstall` dừng thư viện (worker, quét cache) để không cắt ngang việc đang ghi; cài lỗi thì ghi log và để người dùng thử lại.

**Cấu hình provider** nằm trong `config.json` của người dùng (`%APPDATA%\n2a`, hoặc `N2A_CONFIG_DIR`), không bao giờ trong thư mục thư viện:

```json
{ "library": "…", "providers": {
  "c-7f3k2a": { "kind": "tts", "label": "Gateway local", "baseUrl": "http://localhost:20128/v1", "apiKey": "…", "model": "", "voices": ["alloy"], "maxChunkChars": 4000, "extra": {} },
  "c-p91xz0": { "kind": "image", "label": "Gemini ảnh", "baseUrl": "…", "apiKey": "…", "model": "ag/gemini-3.1-flash-image", "extra": { "size": "auto" } },
  "c-t02kd9": { "kind": "text", "label": "Gateway chat", "baseUrl": "…", "apiKey": "…", "model": "…", "extra": {} } },
  "ai": { "coverImage": "c-p91xz0", "summaryText": "c-t02kd9" } }
```

Chỉ đọc/ghi qua `core/user-config.ts` (`readUserConfig`, `updateUserConfig`: ghi gộp, ghi file tạm rồi đổi tên, quyền `0600` ngoài Windows, các lần ghi trong cùng tiến trình xếp hàng) và `core/providers/config.ts` (`readCustomProviders`, `readCustomProvider`, `listCustomProviders` không trả key, `validateCustomProvider`, `saveCustomProvider`, `removeCustomProvider`, `newProviderId`, `CUSTOM_KINDS`). `extra` không được chứa khoá app tự đặt (TTS: `model`, `input`, `voice`, `speed`; ảnh: `model`, `prompt`, `n`): `InputError` khi lưu. Mục không có `kind` (key Azure/Google/OpenAI cũ) bị bỏ qua khi đọc và xoá ở lần ghi kế tiếp; mục có `kind` lạ bị bỏ qua khi đọc nhưng giữ nguyên khi ghi. Lần ghi chỉ đụng khoá `providers`. Đổi thư viện không làm mất provider và lưu provider không làm mất thư viện. File có mà không đọc được hoặc không phải JSON thì **mọi lần ghi bị từ chối** (`UserConfigError`, ra ngoài thành `ProcessingError` với thông điệp nêu đường dẫn file) và file giữ nguyên. Key lưu dạng chữ thường (không mã hoá), vì tiến trình nền (utilityProcess) cũng phải đọc được.

**Thêm loại provider:** thêm vào `CUSTOM_KINDS` (một chỗ duy nhất), một module gọi REST qua `http.ts`, và một `*.network.test.ts` đọc cấu hình từ biến môi trường. Nếu bắt buộc dùng SDK thì thêm tên package vào `src/boundaries/scan.ts` để giữ nó trong một file.

### 3.3 Audio (`core/media/ffmpeg.ts`)

- `resolveFfmpeg()`: với mỗi công cụ, thứ tự tìm là biến môi trường `N2A_FFMPEG`/`N2A_FFPROBE` (phải tồn tại) → cạnh file chạy (gói Windows) → binary đi kèm từ `ffmpeg-static`/`ffprobe-static` → `PATH`. Không có thì `FFmpegMissing`.
- `probeDuration(tools, path)`: đo bằng ffprobe.
- `decodeToPcm(tools, segments, pcmPath)`: giải mã từng file sang PCM s16le, mono, 24 kHz, ghi nối vào `pcmPath`; chèn `pauseMs × 48` byte 0. Trả về `layout` (thời điểm bắt đầu và độ dài audio của từng đoạn, chính xác tới mẫu) và tổng độ dài.
- `probeImage(tools, path)`: ảnh hợp lệ khi byte đầu file là JPEG/PNG/GIF (không dựa vào đuôi), ffprobe thấy đúng một stream `mjpeg`/`png`/`gif` (APNG, WebP, mp3 có ảnh bìa bị loại), và ffmpeg giải mã được khung đầu. Không hợp lệ thì trả `null`.
- `encodeAudio(tools, { pcm, durationMs, output })`: một lượt ffmpeg, PCM → mp3 (`libmp3lame`, mono 24 kHz, CBR 64 kbit/s, `-f mp3`); `-t` đặt độ dài theo PCM. Ghi vào tên `.part`, người gọi đổi tên.
- `webpToPng(tools, src, dest)`: đổi ảnh WebP (ảnh bìa AI) sang PNG trước `probeImage`.
- Tiến trình con chạy bằng `spawn` với mảng tham số (không qua shell), nhận `AbortSignal` để bị kill khi huỷ.
- Lỗi của ffmpeg là `FfmpegError` kèm 500 ký tự cuối của stderr.

### 3.4 Pipeline (`core/pipeline.ts`)

`convert(input, output, provider, settings, options)` là hàm async. Tuỳ chọn: `tools`, `cwd`, `workRoot`, `keepWork`, `concurrency` (2; số hoặc hàm, đọc lại mỗi khi một đoạn xong nên đổi được khi đang chạy), `beforeCall` (chạy trước mỗi lượt gửi kể cả thử lại, nơi `TtsGate` giữ giới hạn; chờ ở đó không tính vào 4 lần thử), `maxRetries` (3), `backoffMs` (1000), `sleep`, `onProgress`, `signal`.

```
loadText → cleanText → splitParagraphs → chunkParagraphs
  → work = <cwd>/.n2a/<sha256(văn bản sạch)[:16]>/
  → mỗi chunk speak=true (song song, giới hạn concurrency):
        đã có audio + .json đọc được trong cache → dùng lại
        ngược lại thử tối đa 1 + maxRetries lần:
            synthesize → ghi .json.part và audio .part → kiểm tra độ phủ → đổi tên .json → đổi tên audio (sau cùng)
  → chờ mọi chunk xong; đã huỷ → AbortError
  → có lỗi → ChunkFailed (chunk lỗi đầu tiên theo thứ tự)
  → segments (khoảng lặng của break cộng vào chunk đọc trước nó)
  → decodeToPcm (layout chính xác từng mẫu) → timeChunk (căn chỉnh hoặc tự chia) → buildCues → formatSrt
  → publishPair: .part.srt → encodeAudio → .part.mp3 → xoá .srt cũ → đổi tên mp3 → đổi tên srt
  → xoá work (trừ khi keepWork)
```

**Cache:** tên file chunk `{index:05d}-{sha256(provider \0 cacheKeyPart \0 text)[:16]}.{format}`. Mỗi chunk có thêm `{tên gốc}.json` = `{ "v": 1, "sentences": [...] | null }`, kể cả khi provider không có mốc (nếu không chunk sẽ bị đọc lại mãi). Audio mà thiếu `.json` (cache giai đoạn 1a), hoặc `.json` hỏng/sai `v`, thì chunk bị đọc lại và ghi đè cả hai file; file audio có mặt nghĩa là chunk đã xong. File đuôi `.part` không bao giờ được coi là cache. Định dạng khoá khác bản Python, nên cache `.n2a/` cũ bị bỏ qua.

**Retry:** chờ `backoffMs × 2^(lần−1)` (1 s, 2 s, 4 s). Lỗi tạm thời và lỗi độ phủ thì thử lại; lỗi cố định thì dừng chunk đó; huỷ thì dừng tất cả ngay.

**Kiểm tra độ phủ:** `chars` = số ký tự chữ và số; bỏ qua khi `chars < 20`. `expected = chars / (11.5 × rate)`; `actual < 0.4 × expected` hoặc ffprobe không đọc được thì thử lại. Hằng số 11,5 đo lại với chương mẫu ngày 2026-11-30 (9.081 ký tự, khoảng 781 giây lời đọc ≈ 11,6).

## 4. Nguyên tắc thiết kế

| Nguyên tắc | Cách thực hiện |
|---|---|
| Không bao giờ xuất file thiếu | Có chunk lỗi là không ghép; kiểm tra độ phủ; mp3/srt ghi qua `.part.mp3`/`.part.srt` |
| Chạy tiếp được sau lỗi hoặc khi huỷ | Cache theo nội dung; ghi `.part` rồi mới đổi tên; `AbortSignal` xuyên suốt |
| Dễ thay provider | Interface + registry; hai loại lỗi; thư viện chỉ ở một file |
| Test được khi không có mạng | `FakeProvider`, `EdgeTransport` thay được, `sleep` truyền vào được; test mạng tách riêng |
| Lỗi thân thiện | Thông báo tiếng Việt |

## 5. Phụ thuộc, build và vận hành

- Runtime: `@andresaya/edge-tts`, `ffmpeg-static`, `ffprobe-static`. `ffmpeg-static` tải binary khi cài, nên `npm ci` cần mạng.
- Build: `npm run build:app` (electron-vite) ra `dist/app/`; `npm run build:e2e-tools` gộp module test `lib-tools` bằng esbuild. `ffmpeg-static`/`ffprobe-static` không bị gộp, được tìm lúc chạy.
- Test: `npm test` (offline, gồm golden và test ranh giới); `npm run test:network` (gọi edge-tts thật; workflow chạy tay `Network tests` trên Linux và Windows). Kiểm tra đầy đủ: `npm run check`.
- Windows: `npm run package:installer` dựng bộ cài NSIS per-user (electron-builder, `electron-builder.yml`); không có bước thêm vào `PATH`. Bộ cài chưa được ký số nên SmartScreen có thể cảnh báo. Xem [ci-installer.md](ci-installer.md).
- Parity với Python: `scripts/golden_from_python.py` chạy trên worktree của `backup` để sinh JSON golden; test TS so khớp tuyệt đối. Đặt `N2A_GOLDEN_DIR` để so một thư mục khác (ví dụ chương thật không commit).

## 6. Giới hạn đã biết

- edge-tts không phải API chính thức: cần mạng, có thể bị giới hạn (HTTP 429) hoặc ngừng hoạt động.
- Chỉ nhận `.txt` UTF-8. Tiêu đề chỉ nhận theo mẫu "Chương N" hoặc đoạn đầu tiên.
- Hằng số 11,5 ký tự/giây hiệu chỉnh cho edge.
- Cache giọng nằm trong `.work/` của thư viện.
- Bộ cài chưa ký số: SmartScreen có thể cảnh báo lần chạy đầu.

## 7. Điểm khác bản Python có chủ ý

| Điểm | Python | TS | Lý do |
|---|---|---|---|
| Ghi file kết quả | Ghi thẳng vào file đích | Qua `<tên>.part.mp3`/`.part.srt` rồi đổi tên theo 5 bước | BR-02: ngắt lúc mã hoá không để lại mp3 cụt, không có mp3 mới đi với srt cũ |
| Thông báo `FFmpegMissing` | Gợi ý `sudo apt install ffmpeg` | Gợi ý biến môi trường và `PATH` | ffmpeg đã đi kèm |
| Thông báo lỗi parse tham số | Của argparse | `Tham số không hợp lệ: <thông báo của parseArgs>` (vẫn mã 2) | Không cần giống từng chữ |
| `n2a` không tham số | Lỗi argparse, mã 2 | In hướng dẫn, mã 0 | Giữ hành vi giai đoạn 0 |
| Timeout lời gọi edge | Do thư viện Python | Hạn chót tổng 60 s mỗi lời gọi | Bản port TS không có sẵn |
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
| `ffmpeg-static` | 5.3.0 (binary tag `b6.1.1`) | Linux: ffmpeg 7.0.2 (johnvansickle); Windows: ffmpeg 6.1.1 essentials (gyan.dev). Cả hai có `libmp3lame` (bộ mã hoá duy nhất app dùng, từ giai đoạn 5); test `ffmpeg.test.ts` kiểm tra trên cả hai OS |
| `ffprobe-static` | 3.1.0 | ffprobe 4.0.2 (binary có sẵn trong package, cho cả Windows) |

`ffmpeg-static` tải binary ở bước cài (`allowScripts` trong `package.json`), nên `npm ci` cần mạng.

## 6. Phụ đề (giai đoạn 1b)

Mã ở `src/core/subtitles/` (`timeline.ts`, `srt.ts`) và `src/core/output-files.ts`.

- **Căn chỉnh** (`alignSentences`): chỉ khi nối `content_signature` của các câu provider ra đúng `content_signature` của văn bản chunk. Câu thứ *i* nhận đúng số ký tự chữ-số của nó; ranh giới được dời qua dấu câu và khoảng trắng đi liền sau. Các đoạn nối lại đúng bằng văn bản chunk. Không khớp (ví dụ edge đọc số thành chữ) thì bỏ mốc của cả chunk và **tự chia**. `ConvertResult.chunksSelfSplit` đếm số chunk phải tự chia, để đo rủi ro này trên chương mẫu.
- **Mốc** của câu = thời điểm bắt đầu chunk + `offsetMs`, kẹp trong [đầu chunk, cuối audio chunk] và không lùi so với câu trước. Mốc của edge dùng nguyên, chưa hiệu chỉnh (chưa có số đo trên máy thật; sẽ ghi lại ở đây nếu cần).
- **Cue** (`buildCues`): chia câu dài bằng đóng gói tham lam tại `, ; :` rồi tại khoảng trắng, mỗi mảnh phải xếp được trong 2 dòng × 42 code point (từ dài hơn 42 bị cắt cứng). Thời gian của câu chia theo số code point. Cue kéo dài ít nhất 1 giây nhưng dừng ở đầu cue sau và ở cuối audio.
- **`.srt`**: UTF-8 NFC, không BOM, `\r\n` kể cả cuối file.
- **Ghi cặp file** (`publishPair`): xem mục 3.5 của spec 1b; `onPublishStep` cho test chèn lỗi trước từng bước.

## 8. Thư viện và job (giai đoạn 2)

Spec: [giai đoạn 2](superpowers/specs/2026-11-30-n2a-phase-2-design.md). (CLI và hợp đồng `--json` đã bị bỏ ở giai đoạn 4.)

```
main/ (app) ─▶ core/library ─▶ core/pipeline ─▶ core/text, providers/base, media, subtitles
```

Mũi tên chỉ đi một chiều. `core/pipeline` và các tầng dưới không import `core/library`; chỉ `core/library/store.ts` import SQLite. Cả hai luật nằm trong `src/boundaries/scan.ts`.

| Đường dẫn | Vai trò |
|---|---|
| `core/library/library.ts` | Lớp `Library`: mọi thao tác (truyện, chương, job, trạng thái, đổi tên file, dọn cache). Kết quả trả về là đối tượng app hiển thị |
| `core/library/worker.ts` | `runQueue`: khoá worker, hàng chờ, tạm dừng, đếm lỗi liên tiếp của dịch vụ đọc (theo provider của chương), ghi `.mp3` + `.srt` vào `out/`, sự kiện tiến độ |
| `core/library/store.ts` | Mở `library.db`, nâng schema theo `PRAGMA user_version`, từ chối DB mới hơn (`LibraryTooNew`) và DB trước giai đoạn 5 (`LibraryTooOld`) |
| `core/library/naming.ts` | Slug, tên file hợp lệ trên Windows, tiêu đề chương |
| `core/library/stored-text.ts` | `normalizeStoredText`: bỏ BOM, đổi `\r\n` thành `\n`; dùng khi nhận văn bản chương và khi đọc lại để so sánh, quét, tìm đề xuất. Tóm tắt truyện và chi tiết chương đọc thẳng file, không qua hàm này |
| `core/library/thumbnail.ts` | Vẽ thumbnail tự tạo thành PNG |
| `core/library/config.ts` | Thư viện hiện tại: `N2A_LIBRARY` → file cấu hình (đọc/ghi qua `core/user-config.ts`) |
| `core/library/errors.ts` | `InputError`, `NotFound`, `Busy`, `ProcessingError`, `LibraryTooNew`, `LibraryTooOld` (kèm mã lỗi `code` để app đổi thành thông điệp) |
| `main/font.ts` | Tìm font đóng gói kèm theo vị trí của app (`assets/fonts/`, hoặc thư mục tài nguyên khi đã đóng gói). Font dự phòng (`DejaVuSans.ttf`) nằm trong `src/main/index.ts`, không phải `main/font.ts` |
| `main/version.ts` | Chuỗi phiên bản của app (`major.minor` + số build) |

### Các quyết định của người xây dựng (mục 6 của spec)

- **SQLite: `node:sqlite`.** Có sẵn trong Node 24 và trong Node của Electron 45, không cần cờ thử nghiệm, không có module native phải build lại. Không dùng `better-sqlite3`. Chế độ WAL, `busy_timeout` 5 giây, giao dịch ngắn `BEGIN IMMEDIATE`, không giữ giao dịch lúc chờ TTS.
- **Giọng là cặp provider + giọng** (spec 2026-12-01-nhieu-provider-tts): `settings.provider` (mặc định `edge`) và `stories.provider`, cùng `voice`; truyện theo mặc định thì cả hai null (bất biến: cùng null hoặc cùng có giá trị). `effective(story)` trả `{ provider, voice, rate }`; `reasonsFor` so cặp provider + giọng và tốc độ với `audio_provider`/`audio_voice`/`audio_rate` (lý do `giong-toc-do`) và băm văn bản với `audio_text_hash` (`noi-dung`). Không còn lý do lệch theo nền.
- **Worker chọn provider theo từng chương:** `runQueue` nhận `provider` (đóng vai mọi provider: test, `N2A_PROVIDER=fake`) hoặc `providerFor(name)` (mặc định `getProvider`, gọi **mỗi chương**, nên đọc lại `config.json`). Chương ghi `audio_provider` bằng provider *hiệu lực*, không phải tên `fake`. Tạo provider nằm trong khối `try` của chương: provider chưa có key chỉ làm lỗi chương của nó, hàng chờ không dừng. Bộ đếm lỗi liên tiếp (`EDGE_LIMIT` = 2) về 0 khi provider hiệu lực đổi giữa hai chương; chạm ngưỡng thì dừng hàng chờ với `pause_reason` là tên provider đó (`tay` là dừng bằng tay). Giao diện ghi "Không gửi được tới <Nhãn>".
- **Đổi giọng mặc định** (`setDefaults`, `previewDefaultVoice`): `keep` ghim các truyện đang theo mặc định vào cặp cũ, trong cùng một giao dịch với việc đổi `settings`. **Gỡ provider** (`previewRemoveProvider`, `moveStoriesToDefault`): chặn khi giọng mặc định dùng nó; chuyển các truyện ghim về mặc định (giữ tốc độ riêng) trong một giao dịch, rồi `api.removeProvider` mới xoá mục trong `config.json`.
- **Schema** (phiên bản 10, giai đoạn 6a): `settings` (một dòng), `stories` (kèm `source`, `toc_done`, `fetch_error` của truyện lưu từ nguồn), `chapters` (kèm `fetch_state`/`fetch_error`/`fetched_at` của chương chưa có văn bản, các cột `audio_*` của audio đã tạo, `work_*` của cache giọng và `wanted_file`/`rename_pending`), `jobs`, `job_items`, `worker` (một dòng), `pending_deletes`. Truyện không còn cột nền (`bg_*`). Các bước nâng cấp là mảng `MIGRATIONS` trong `store.ts`: phần tử đầu dựng toàn bộ schema của `BASE_VERSION` (= 9) cho thư viện mới; bước `i` nâng `user_version` lên `BASE_VERSION + i` (hiện có một bước, 9 → 10, xem §9). Mỗi bước đọc lại `user_version` trong giao dịch ghi (hai tiến trình mở lần đầu cùng lúc). Thư viện có `user_version` 1–8 (tạo trước giai đoạn 5) bị từ chối bằng `LibraryTooOld` trước khi ghi gì vào file; app hiện màn "thư viện cũ" (`AppState` `too-old`) và cho chọn thư mục khác. Không còn `settings.notice`/`takeNotice`.
- **Tốc độ** lưu dạng hệ số số thực làm tròn 2 chữ số thập phân (`1.0` và `1` là một), cùng dạng với `--rate` của `convert`.
- **Thumbnail tự tạo** (khác spec, vì `ffmpeg-static` không có bộ lọc `drawtext`/freetype): vẽ bằng `opentype.js` từ `assets/fonts/DejaVuSans.ttf` (đủ dấu tiếng Việt, giấy phép tự do), rasterize 4× theo chiều dọc, ra PNG xám 1280×720: nền trắng, chữ đen ở giữa, tự xuống dòng và thu nhỏ khi tên dài. Không phụ thuộc bản ffmpeg nên app và CI Windows cho cùng một ảnh. Không áp dụng kerning/ghép chữ, tiếng Việt dựng sẵn (NFC) không cần.
- **Khoá worker:** dòng `worker` có pid, mã khởi động tiến trình (Linux: `/proc/<pid>/stat`; nơi khác chỉ kiểm tra pid còn sống), tên và heartbeat. Heartbeat 10 giây, khoá bỏ sau 60 giây; pid chết thì lấy ngay. Worker kiểm tra khoá mỗi giây và trước khi ghi kết quả.
- **Tiến độ** ghi vào DB tối đa mỗi giây; sự kiện `progress` phát cho mỗi đoạn.
- **Chương mất file** (`mat-file`) cũng được "Tạo audio chương chưa có" (`createJob({ missing })`) chọn, vì không còn audio để nghe.
- **Khoảng chương** (`createJob({ story, range: { from, to } })`, app `createRangeJob`): lấy chương ở vị trí `from..to` mà chưa ở trạng thái `co-audio`; chương đã có audio đúng không vào job và được đếm ở `alreadyDone`. Khoảng sai (không nguyên, `from > to`, ngoài số chương) hoặc mọi chương đã có audio → `InputError`.
- `pipeline.convert` có thêm callback `onChunkResult` ("ok", "permanent", "transient") để worker đếm đoạn thất bại liên tiếp (dấu hiệu edge bị chặn). Không có thay đổi nào khác ở pipeline.
- Chương được làm trong `.work/<id>/` (cache chunk ở thư mục con theo hash, kết quả tạm ở `audio.mp3`/`.srt`), rồi chuyển vào `out/` với tên tính tại thời điểm xong. Sau khi xong, `.work/<id>/` **được giữ lại** (chỉ còn cache chunk) để render lại mà không phải đọc lại giọng, trừ khi `settings.work_keep_hours = 0` (spec 2026-12-04-file-tam-giu-lai). Hạn mặc định 48 giờ tính từ lần cuối chương được dùng đến (`chapters.work_used_at`); `Library.sweepWork()` dọn quá hạn khi mở thư viện và khi hàng đợi chạy xong, `cleanCache()` dọn tất cả. Cả hai chỉ đụng `.work/`, bỏ qua chương trong job `cho`/`dang-chay`/`tam-dung`, kiểm tra lại ngay trước khi dọn từng chương và đổi tên vào `.work/.trash/` trước khi xoá (xoá dở thì ghi `pending_deletes`). Các cột `chapters.work_*` là ảnh chụp văn bản/giọng/tốc độ mà cache đang giữ; `chapterStatus` dùng nó và một lần `existsSync` để trả `voiceCache`. `pipeline.convert` có thêm `onVoiceReady` (gọi một lần khi mọi chunk đã có audio) để worker ghi `work_complete`.

## 9. Nguồn truyện và tải chương (giai đoạn 6a)

Spec: [giai đoạn 6a](superpowers/specs/2026-12-13-giai-doan-6a-discover-design.md).

```
main/ (app) ─▶ core/library (downloads.ts) ─▶ core/sources ─▶ core/text/loader (InputError)
```

| Đường dẫn | Vai trò |
|---|---|
| `core/sources/types.ts` | Hợp đồng `Source` (`suggestions`, `search`, `story`, `openToc`, `chapter`, `owns`), `StoryCard`, `StoryInfo`, `ChapterResult` (`ok` hoặc `locked`). `openToc(url, ctx)` đọc trang 1 và trả `TocReader` (`pages` = số trang, `read(k)` đọc trang `k` bất kỳ, theo thứ tự nào cũng được; trang 1 không tốn thêm lượt), nên việc tải làm tiếp từ trang đang dở và tự kiểm đọc được trang cuối |
| `core/sources/http.ts` | `PoliteClient`: mỗi host một lượt một lúc, theo `robots.txt` (401/403 khi tải robots là `SourceRefused`; 404 và các 4xx khác coi như không cấm gì; nhớ theo trang, không tải lại khi đổi IP), chặn chuyển hướng ra trang đăng nhập. `forSource(id)` trả `SourceHttp` gắn với một nguồn, nên mỗi lượt gọi mang mã nguồn (giới hạn) và việc đang làm (`discover`, `toc`, `chapters`; đổi bằng `as(use)`) để biết có đi qua proxy không. **Không còn khoảng cách cứng**: trước mỗi lượt (kể cả `robots.txt` và từng bước chuyển hướng) client hỏi `SourceGate` (xem "Giới hạn tải và proxy" dưới đây) gọi qua IP nào, chờ tới khi nào, hay dừng; phải chờ thì trả lượt của host rồi xếp hàng lại, nên tìm kiếm không kẹt sau việc nền, và mỗi lần chờ gọi `ctx.onWait` (loại chờ: giới hạn tải hoặc đang kiểm proxy). Lượt lỗi được gọi lại ngay theo nhịp giới hạn giây, không chờ `Retry-After`, không lùi; gate quyết định khi nào IP đã lỗi và yêu cầu dừng (`SourceLimited`, `SourceRefused`, `SourceTransient`, `SourceNoExit`). Cả lượt tối đa 30 giây. Lượt `interactive` (tìm kiếm, xem truyện, ảnh bìa) phải chờ hơn 10 giây (`INTERACTIVE_MAX_WAIT_MS`) thì báo ngay (`SourceBusy`), và đi trước lượt `background` khi trả host. Ảnh bìa của Discover (`cover`) đi sau cùng, và ảnh không còn trên màn hình thì bị bỏ khỏi hàng chờ hoặc cắt giữa chừng (`discoverCoverDrop`), nên tìm kiếm và mở truyện không phải đợi chúng. Lượt bị cắt (Dừng, tắt app) báo `{ aborted: true }`, không tính là IP lỗi. `robots.txt` hiểu `*` và `$`. `getText(url, { ignoreRobots: true })` bỏ qua `robots.txt` cho đúng một lượt đó (không cho bước chuyển hướng), chỉ tìm kiếm của truyenhh.com dùng; giới hạn và user-agent vẫn như cũ. `getBytes` kiểm loại và cỡ trước khi đọc thân |
| `core/sources/webnovel-vn.ts` | Nguồn webnovel.vn: đọc HTML bằng `node-html-parser`; thiếu selector bắt buộc thì ném `SourceLayoutChanged`, không trả danh sách rỗng |
| `core/sources/truyenhh-com.ts` | Nguồn truyenhh.com ([spec](superpowers/specs/2026-12-28-nguon-truyenhh-design.md)): hai hàng đề xuất, tìm kiếm `/?s=` (bỏ qua `robots.txt`), mục lục nhiều trang `?tc=<k>`, nội dung chương bỏ quảng cáo; cùng luật `SourceLayoutChanged`, không bao giờ trả `locked` |
| `core/sources/metruyenchu-com-vn.ts` | Nguồn metruyenchu.com.vn ([spec](superpowers/specs/2026-12-30-nguon-metruyenchu-design.md)): hai hàng đề xuất, tìm kiếm `/search?q=`, mục lục trang truyện rồi `/get/listchap/<bid>?page=<k>` (JSON; trang vượt quá trang cuối trả lại trang 1 nên kiểm số trang và địa chỉ trùng), nội dung chương ở `.truyen`. Chương đòi mã (`#formcode`) là `locked`, không bao giờ lấy mã; trang chương để trống thật sự trả văn bản rỗng (thành lỗi tải của riêng chương đó), thiếu hay lạ phần tử thì `SourceLayoutChanged` |
| `core/sources/html.ts` | Hàm chữ dùng chung cho các nguồn HTML: `clean` (gộp khoảng trắng), `paragraphs` (mỗi đoạn một dòng) |
| `core/sources/config.ts` | Trong `config.json`: bật/tắt nguồn `sources.<id>.enabled` (thiếu = bật), giới hạn `sources.<id>.limit` (`perSecond`, `perMinute`, `perHour`; chỉ có khi người dùng đã đặt), `sources.<id>.proxy` (Dùng proxy) và nhóm `proxy` (`mode` = `fixed` / `sequential` / `perRequest`, `fixed` = id dòng đã chọn, không mật khẩu, `use` = `{ discover, toc, chapters }`: việc nào đi qua proxy, mặc định chỉ `chapters`). Giá trị sai hay thiếu thì dùng mặc định |
| `core/sources/limits.ts` | Kiểu `SourceLimit`, **hằng số mặc định duy nhất** `DEFAULT_LIMIT` (5 lượt/giây, phút và giờ trống), giá trị lớn nhất mỗi ô, và hàm thuần tính lúc sớm nhất được gọi tiếp từ danh sách lượt gọi (bỏ qua lượt ghi ở tương lai khi đồng hồ bị chỉnh lùi) |
| `core/sources/history.ts` | `SourceHistory`: lượt gọi theo (trang, IP), IP lỗi (`Fault`: loại, trang hay mọi trang, đến khi nào), bản ghi bị chặn gần nhất của mỗi nguồn kèm đề xuất (`BlockRecord`), IP mỗi nguồn đang bám (Lần lượt). Lưu ở `source-history.json` trong thư mục cấu hình, giữ 24 giờ; file hỏng hay thiếu thì coi như chưa có |
| `core/sources/suggest.ts` | `suggest` (bảng "Cách tính đề xuất", BR-21) và `openSuggestion` (đề xuất còn hiện không). Hàm thuần, không ghi gì |
| `core/sources/gate.ts` | `SourceGate` (`next` trả IP ra, chờ hay dừng; `report` nhận kết quả), `FaultRules` (bảng lỗi BR-11, chung cho mọi gate: 3 lần lỗi liền trên một (IP, trang), giờ lỗi theo loại), `HomeGate` (IP nhà), `RoutingGate` (hỏi `usesProxy(source, use)` ở mỗi lượt rồi chuyển sang `HomeGate` hay `ProxyPool`; kết quả luôn về gate đã cấp IP) |
| `core/sources/net-guard.ts` | Khoá mạng ngoài: `guardedFetch` và `assertHostAllowed` là lối ra thật duy nhất của code nguồn và proxy; trên GitHub Actions hoặc với `N2A_LOOPBACK_ONLY=1` chỉ được nối tới máy này (127.0.0.0/8, `localhost`, `::1`). `vitest.offline.ts` bật khoá này cho `npm test` |
| `core/proxy/parse.ts`, `store.ts` | Đọc dòng proxy (`http`, `socks5`, `{session}`, tối đa 500), che mật khẩu (`maskLine`); `ProxyStore` đọc, thêm, xoá dòng của `proxies.txt` mà giữ ghi chú và thứ tự, và theo dõi file đổi |
| `core/proxy/transport.ts` | `openTunnel(line)`: `fetch` của `undici` qua đường hầm tự mở (HTTP `CONNECT` hoặc SOCKS5), nối tối đa 5 giây, TLS thẳng với trang bằng kiểm tra chứng chỉ mặc định; `TunnelError` và `faultKindOf` phân loại lỗi (`connect`, `timeout`, `cert`, `auth`) |
| `core/proxy/check.ts` | `checkProxies`: 20 dòng một lúc, 8 giây mỗi dòng, trang kiểm IP (`CHECK_URL`); kiểm IP nhà trước và kiểm lại sau mỗi dòng hỏng kiểu mất mạng, nên rớt Wi-Fi không làm cả danh sách bị loại |
| `core/sources/uses.ts` | `withUses(source)`: gắn việc đang làm (`discover`, `toc`, `chapters`) cho mọi lượt gọi của một nguồn; `Controller.sources()` bọc mọi nguồn bằng hàm này, file nguồn không cần biết |
| `core/proxy/modes.ts`, `pool.ts` | `modes.ts`: ba chế độ, hàm thuần, chọn dòng cho lượt kế tiếp. `ProxyPool`: trạng thái kiểm từng dòng, lỗi theo IP ra, IP mỗi nguồn bám, thử mạng nhà khi hai proxy liền không nối được; là một `SourceGate`, không bao giờ trả lối ra thẳng |
| `core/proxy/sim/` | Mô phỏng tải hàng nghìn chương với đồng hồ ảo, trang và proxy giả; chỉ dùng trong test |
| `core/sources/index.ts` | `builtinSources(env)` trả `[webnovel-vn, truyenhh-com, metruyenchu-com-vn]`; địa chỉ gốc thay được bằng `N2A_SOURCE_BASE_WEBNOVEL_VN` / `N2A_SOURCE_BASE_TRUYENHH_COM` / `N2A_SOURCE_BASE_METRUYENCHU_COM_VN` chỉ khi `N2A_E2E=1`, và khi đó nguồn nào thiếu biến địa chỉ gốc bị bỏ khỏi danh sách (e2e không bao giờ gọi trang thật) |
| `core/library/downloads.ts` | `runDownloads`: tải mục lục từng trang, xong mỗi trang thì tải luôn chương của trang đó (sau 5 chương khoá liên tiếp chỉ còn tải mục lục); nhớ trang kế tiếp (`toc_next`, `toc_pages`) nên làm tiếp từ chỗ dở; chạy nền, không bao giờ tạo job audio. Bộ lập lịch: xem mục 10 |

- **Schema 10** (`store.ts`, migration thứ hai): `stories.source/toc_done/fetch_error`, chỉ mục duy nhất `(source, source_url)`; `chapters.fetch_state/fetch_error/fetched_at`. Bất biến: `fetch_state IS NULL` khi và chỉ khi chương đã có văn bản. Thư viện schema 9 (giai đoạn 5) được nâng, không bị từ chối (smoke kiểm 9 → 10).
- **Luật import** (`src/boundaries/scan.ts`): `node-html-parser` chỉ được import trong `core/sources/`; `core/sources` không import `core/library` (ngược lại `core/library/downloads.ts` import `core/sources`).
- **App**: `Controller` giữ một `PoliteClient` và một vòng `runDownloads` riêng, tách khỏi hàng chờ TTS; lệnh Discover (`discoverSuggestions/Search/Story/Cover/Save`, `retryFetch`, `resumeFetch`, `setSourceEnabled`) nằm trong `main/api.ts`. Khi thư viện đóng, việc tải bị huỷ và chờ xong trước. Không còn biến rút ngắn nhịp cho e2e: e2e đặt `perSecond: 100` vào `config.json` (`fastSources` trong `scripts/e2e/lib/harness.mjs`).
- **E2e**: `scripts/e2e/lib/fixture-server.mjs` phát lại fixture thật cấu trúc (`core/sources/fixtures/webnovel-vn/`, đã thay nội dung) trên 127.0.0.1; flow `scripts/e2e/flows/discover.mjs`. truyenhh.com: flow `scripts/e2e/flows/discover-truyenhh.mjs` có máy chủ nhỏ riêng phát `core/sources/fixtures/truyenhh-com/`. metruyenchu.com.vn: flow `scripts/e2e/flows/discover-metruyenchu.mjs` với `scripts/e2e/lib/metruyenchu-server.mjs` phát `core/sources/fixtures/metruyenchu-com-vn/` (lưu truyện, chương rỗng lỗi tải, chương cuối khoá, kiểm tra chương mới mở chương cũ bị khoá).

### Giới hạn tải và proxy (2026-12-31)

Spec: [giới hạn tải và proxy](superpowers/specs/2026-12-31-proxy-nguon-truyen-design.md). Quy tắc: BR-11, BR-21, BR-22 trong [nghiep-vu.md](nghiep-vu.md).

```
PoliteClient ── next(source, use, host, tried) ──▶ RoutingGate ── usesProxy(source, use)? ──┬─▶ HomeGate ─ guardedFetch
     ▲                                                                                     └─▶ ProxyPool ─ openTunnel ─ proxy ═ TLS ═▶ trang
     └──────────── report(status | failed | aborted) ◀── FaultRules ◀── SourceHistory (source-history.json)
```

- **Gate**: `PoliteClient` không tự quyết IP hay nhịp. Mỗi lượt nó hỏi `next`: được một `Exit` (IP ra và `fetch` của nó), một lệnh chờ (giới hạn tải, hay danh sách proxy đang kiểm) hoặc một lỗi dừng. Xong lượt thì `report`. `FaultRules` là bảng lỗi duy nhất, dùng chung cho IP nhà và proxy, nên một IP được đếm giống nhau dù đi đường nào. Chỉ lệnh của người dùng (`setSourceLimit`, `resetSourceLimit`, `applySuggestion`) ghi giới hạn; `core/sources/{http,gate,suggest,history}.ts` và `core/proxy` không import hàm ghi. Ghi giới hạn gọi `gate.touch()`, nên lượt đang chờ được tính lại ngay.
- **Pool**: `ProxyPool` giữ dòng của `proxies.txt` (`Controller` đọc lại khi file đổi và chỉ kiểm dòng mới hoặc đổi mật khẩu), kết quả kiểm trong bộ nhớ, và chọn dòng theo `modes.ts`. Lịch sử và lỗi tính theo IP ra; dòng `{session}` tính theo id dòng. Khi hai proxy liền nhau không nối được, pool thử trang kiểm IP bằng đường thẳng; không được thì dừng nguồn vì mạng và không đánh dấu proxy nào. Pool báo `switched` (dòng báo nhỏ, sự kiện `source-ip`) và `changed` (sự kiện `sources-changed`, Cài đặt tải lại tối đa hai lần một giây).
- **History**: `source-history.json` (thư mục cấu hình, không nằm trong thư viện, không đổi schema) giữ lượt gọi 24 giờ, IP lỗi, bản ghi bị chặn và đề xuất của mỗi nguồn, IP mỗi nguồn bám. Nhờ vậy mở lại app không quên một IP sắp chạm giới hạn giờ, và thông báo dừng còn nguyên. Dấu dừng nguồn vẫn là bảng `source_stops` (loại mới `broken` = 5xx, `proxy` = hết lối ra).
- **Đường hầm**: proxy chỉ mở đường hầm (`CONNECT host:port`, cả với trang `http`) hoặc SOCKS5; n2a nói TLS thẳng với trang trong đường hầm đó, nên proxy không đọc, không sửa được nội dung, và 429/403 nhận được chắc chắn là của trang. Chứng chỉ luôn được kiểm. Lượt qua proxy dùng `fetch` của gói `undici` (dependency chính) với `new Agent({ connect })` tự viết, vì `fetch` có sẵn của Node có thể khác phiên bản với `Agent` của gói.
- **Vì sao không dùng `undici.ProxyAgent`**: đo ngày 2026-12-31 với undici 7.30.2, proxy cắt kết nối thì `ProxyAgent` tự gửi `CONNECT` lại liên tục (4.952 lần trong 3 giây) và chỉ báo "quá giờ". Hàm `connect` riêng mở đúng một kết nối mỗi lần lỗi và trả mã lỗi rõ, để `FaultRules` đếm đúng 3 lần.
- **Mật khẩu**: chỉ nằm trong `proxies.txt`. Giao diện nhận dòng đã che (`ProxyRowView.shown`), lỗi không mang mật khẩu, log vận hành thêm mật khẩu của `proxies.txt` vào danh sách che (`proxySecrets` trong `main/oplog.ts`). File xuất cài đặt không mang giới hạn hay cài đặt proxy.
- **App**: lệnh `sourceLimits`, `setSourceLimit`, `resetSourceLimit`, `applySuggestion`, `dismissSuggestion`, `retrySource`, `proxyState`, `setSourceProxy`, `setProxyMode`, `setProxyUse`, `setFixedProxy`, `assignSource`, `moveSource`, `addProxies`, `importProxyFile`, `openProxyFolder`, `removeProxies`, `removeDeadProxies`, `checkProxies` trong `main/api.ts`. Giao diện: `SourceBlockedNotice.tsx` (thông báo dừng và dòng báo nhỏ, ở Thư viện, màn hình truyện, Cài đặt), ô giới hạn và "Dùng proxy" ở Cài đặt > Nguồn truyện, `ProxySettings.tsx` (Cài đặt > Proxy). `N2A_PROXY_CHECK_URL` thay trang kiểm IP, chỉ khi `N2A_E2E=1`.
- **E2e**: `scripts/e2e/flows/source-limit.mjs` (IP nhà với giới hạn mặc định, rồi qua proxy giả của `scripts/e2e/lib/proxy-server.mjs`: mỗi proxy nối ra từ `127.0.0.(10+i)` nên máy chủ giả `setLimitPerIp` thấy mỗi proxy là một IP); `scripts/e2e/packaged.mjs` tải một chương qua proxy giả trong bản đóng gói.

## 10. Giữ truyện khớp với nguồn (giai đoạn 6b)

Spec: [giai đoạn 6b](superpowers/specs/2026-12-14-giai-doan-6b-dong-bo-nguon-design.md) · plan đã xoá sau PR #20 (xem lịch sử git).

| Đường dẫn | Vai trò |
|---|---|
| `core/library/source-sync.ts` | Quy tắc thuần: `tocTrustProblem` (mục lục có đáng tin không), `planTocApply` (thêm, đổi tiêu đề, "không còn ở nguồn", "có lại", thứ tự), `planTailApply` (chỉ thêm chương mới từ phần cuối mục lục), `syncDecision` (bảng đồng bộ nội dung), hằng `TAIL_MAX_PAGES` (5), `AUTO_AUDIO_CAP` (50) |
| `core/library/chapter-fetch.ts` | Tải từng chương còn `chua-tai` của một truyện (`drainPending`, generator nhường sau mỗi chương; `chosenOnly` chỉ lấy chương có `force_open`), đếm chuỗi chương khoá, điều kiện nhận văn bản (`acceptChapterText`), kiểu sự kiện tải; `downloads.ts` và `source-check.ts` cùng dùng, không import ngược lại |
| `core/library/source-check.ts` | `checkStory` (kiểm bằng tay): đọc toàn bộ mục lục, áp dụng một giao dịch (`Library.applyToc`), tải chương mới, thử mở lại các chương khoá ("tường khoá", tối đa 5 chương còn khoá), phát `check-done` kèm tóm tắt. Trang đã đọc được giữ trong `TocCache` (bộ nhớ của tiến trình chính, theo truyện, tối đa `TOC_CACHE_MS` = 24 giờ) khi bị dừng vì lỗi hoặc nhường việc, nên lần sau đọc nối. `checkTail` (tự kiểm mỗi ngày): trang 1, trang cuối, lùi tới khi gặp chương đã biết còn ở nguồn (tối đa 5 trang, quá thì chuyển sang đọc toàn bộ); chỉ thêm chương (`Library.applyTail`), không đánh dấu "không còn ở nguồn", thử mở một chương khoá. `syncStory`: đồng bộ nội dung |
| `core/library/source-stop.ts` | `sourceStopOf(e)`: lỗi nào dừng nguồn (`limited` = `SourceLimited`, `network` = `SourceTransient` không có mã HTTP, `broken` = 5xx, `refused`, `layout`, `proxy` = `SourceNoExit`); `null` với 404 và lỗi ghi file |
| `core/library/downloads.ts` | Bộ lập lịch `runDownloads`: một luồng cho cả thư viện. Mỗi việc là một generator nhường sau mỗi trang mục lục hoặc mỗi chương; sau mỗi bước chọn lại việc gấp nhất theo `RANK`: `selected` (chương người dùng chọn, `force_open = 1`) → `check` (kiểm bằng tay, `check_wanted = 1`) → `download` (mục lục và chương xen kẽ, truyện lưu trước đi trước) → `tail` (tự kiểm, `check_wanted = 2`) → `sync` (`sync_wanted`); cùng hạng thì việc đã bắt đầu thắng. Việc bị nhường làm tiếp đúng chỗ dở. Danh sách việc lấy từ DB (`Library.sourceWork`, không có bảng hàng chờ), bỏ truyện của nguồn đang dừng hoặc tắt, truyện có `fetch_error`; truyện người dùng dừng chỉ chạy việc người dùng yêu cầu sau khi dừng (`selected`, `check`, `sync`; Dừng xoá các yêu cầu đang chờ). Lỗi dừng nguồn (`sourceStopOf`) ghi `source_stops`, phát `source-stop` và bỏ mọi việc của nguồn đó (trang đổi cấu trúc ghi thêm `fetch_error` cho truyện); 404 ở trang truyện/mục lục và lỗi không mong đợi (lỗi code, lỗi ghi đĩa) ghi `fetch_error` cho riêng truyện đó, nên không bị chạy lại mỗi nhịp. `onEvent` kèm loại việc (`WorkKind`) và `onWorkEnd` báo việc kết thúc, để `Controller` giữ tiến độ riêng cho từng việc của một truyện |

- **Schema 11** (`store.ts`, migration thứ ba, 10 → 11): `stories.auto_check/auto_audio/check_wanted/checked_at/check_error`; `chapters.source_hash/source_title/gone_at/conflict_hash/sync_wanted/is_new/force_open`; bảng `source_removed` (bia mộ).
- **Bia mộ**: xoá một chương có `source_url` ghi địa chỉ vào `source_removed` trong cùng giao dịch, nên lần kiểm sau không thêm lại. Menu truyện có "Thêm lại chương đã xoá (N)": xoá bia mộ rồi đặt `check_wanted`.
- **`is_new`** là nguồn duy nhất của nhãn "+N mới" (thẻ thư viện) lẫn chấm "mới" trong danh sách; nút "Đã xem" đặt về 0. **`force_open`** là cờ của nút "Thử mở lại": tải chương dù đang trong chuỗi khoá.
- **App**: lệnh `checkSource`, `previewSync`, `syncSource`, `pauseStory` (Dừng), `resumeFetch` (Tiếp tục), `downloadChapters(slug, ids)` (Tải nội dung, trả `{ queued, skipped }`), `sourceStops`, `resumeSource` (nút tiếp tục trên thông báo dừng), `setSourceOptions`, `markNewSeen` nằm trong `main/api.ts`; thông báo hệ thống khi có chương mới và cửa sổ đang ẩn. `Controller.dailyChecks()` chạy khi mở thư viện và khi cửa sổ được mở lại (`showWindow`): `Library.queueDailyChecks` so ngày theo giờ máy với `settings.daily_check`, khác ngày thì lưu ngày mới, bỏ dấu dừng nguồn `network`/`broken` (IP bị chặn, hết proxy hay trang đổi cấu trúc vẫn chờ người dùng) và đặt `check_wanted = 2` cho truyện có nguồn bật, mục lục xong, `auto_check`, không dừng, không lỗi, chưa kiểm trong ngày. Không còn bộ hẹn giờ định kỳ. `DownloadStatus.wait` cho biết truyện đang chờ thử lại (lần, giờ, mã HTTP). Log vận hành ghi `source-stop` (lý do, mã HTTP, giờ nên thử lại) và `wait`.
- **Schema 17** (`store.ts`, 16 → 17, [spec](superpowers/specs/2026-12-31-dieu-khien-tai-truyen-design.md)): `stories.paused` (người dùng dừng), `stories.toc_next`/`toc_pages` (trang mục lục kế tiếp, tổng số trang); `check_wanted` 1 = kiểm toàn bộ, 2 = phần cuối; `settings.daily_check` (ngày `YYYY-MM-DD` của lần tự kiểm gần nhất); bảng `source_stops(source, kind, message, retry_at, at)` = dấu dừng nguồn. Chương `loi-tai` vì lỗi tạm thời trước đây (câu lỗi có "tạm thời không phản hồi") được trả về `chua-tai`. Ba loại dừng độc lập: `paused` (bỏ bằng Tiếp tục), `fetch_error` (bỏ bằng Tiếp tục, Kiểm tra chương mới hoặc Tải nội dung), dấu dừng nguồn (bỏ bằng bất kỳ nút tải nào ở truyện của nguồn đó, hoặc sang ngày mới với `network`/`broken`).
- **E2e**: flow `scripts/e2e/flows/source-check.mjs`; `fixture-server.mjs` có `setState({ lastChapter, openUpTo, gone, changed })` và sinh mục lục theo trạng thái đó (20 chương mỗi trang). Flow `scripts/e2e/flows/source-stop.mjs` (dừng vì 429, mở lại app, Tiếp tục, Dừng, Tải nội dung, tiếp tục từ thông báo dừng) dùng `setLimit({ after, retryAfter })`: sau `after` yêu cầu nữa mọi trang trừ `robots.txt` trả 429 kèm `Retry-After`.

## 11. Video ghép (giai đoạn 7a, 7b)

Spec: [giai đoạn 7](superpowers/specs/2026-12-14-giai-doan-7-video-ghep-design.md) · plan 7a đã xoá sau PR #21 (xem lịch sử git) · [plan 7b](superpowers/plans/2026-12-16-giai-doan-7b-nghe-thu-va-do-that.md).

| Đường dẫn | Vai trò |
|---|---|
| `core/media/video.ts` | Hằng số chuẩn hoá (1280×720, 30 fps, GOP 60, CRF 23, AAC 48 kHz), `probeAsset`, `normalizeVideo`, `normalizeSound`, danh sách lặp `loopList`, chuỗi lọc âm thanh `audioGraph`, `renderVideo` (hai bước: các đoạn tiếng 10 phút mã hoá song song rồi nối ADTS; sau đó một lượt ffmpeg chép thẳng hình và tiếng, `audio-parts.ts` chia đoạn, `pool.ts` chạy song song, chuỗi lọc đọc từ file (`-/filter_complex` với ffmpeg ≥ 7, `-filter_complex_script` với ffmpeg 6 — bản Windows của ffmpeg-static), tiến độ từ `-progress`). Không import `core/library` |
| `core/media/timeline.ts` | Mốc chương từ độ dài (`chapterSpans`, khoảng lặng `CHAPTER_GAP_MS` = 1500 sau mỗi chương trừ chương cuối) và file `;FFMETADATA1` (`ffmetadata`, thoát `=`, `;`, `#`, `\`, xuống dòng) |
| `core/subtitles/srt.ts` | `concatSrt`: nối `.srt` các chương theo giờ bắt đầu, đánh số lại từ 1 (hàm thuần) |
| `core/library/assets.ts` | Kho `<thư viện>/_assets/video/<id>.mp4` và `_assets/sound/<id>.m4a`: thêm, đổi tên, thử lại, xoá (từ chối khi đang dùng trong job video chưa xong), `runAssetPrep` (chuẩn hoá ở nền, ghi `.part.*` rồi đổi tên), `resetInterruptedAssets` |
| `core/library/video.ts` | `VideoMix`, `videoPreview` (ready / needAudio / skipped, một lượt đọc DB), `createVideoJob` (kiểm lại quy tắc trong một giao dịch, ghi `stories.video_mix`), `runVideoJob` (kiểm lại, chụp đầu vào vào `.work/video-<job>/`, dựng, kiểm đầu ra, xuất vào `<truyện>/video/` không ghi đè), `listVideos`, `dropVideo` |
| `core/library/worker.ts` | `runQueue` có nhánh job `kind = 'video'` gọi `runVideoJob`, dùng chung khoá worker, nhịp tim, tạm dừng, huỷ, ngắt |
| `main/controller.ts` | `scheduleAssetPrep` / `stopAssetPrep` (theo mẫu `runDownloads`); chỉ controller của main mở thư viện với `LibraryOptions.resetAssets` |
| `renderer/src/AssetsScreen.tsx`, `VideoDialog.tsx` | Tab "Tài nguyên"; hộp "Tạo video" (khoảng chương, hình, nền, ba thanh âm lượng); mục "Video đã tạo" trong `StoryScreen.tsx`, dòng job video trong `JobsScreen.tsx` |

- **Schema 12** (`store.ts`, migration thứ tư, 11 → 12): bảng `assets`, `video_jobs` (phần riêng của một dòng `jobs` có `kind = 'video'`), `videos`; cột `stories.video_mix`. Bỏ một dòng `videos` không xoá file.
- **Schema 13** (`store.ts`, migration thứ năm, 12 → 13): bảng `chapter_speech` (`base`, `text`) giữ bản đọc sửa tay; cột `chapters.speech_hash` (`NULL` = không sửa). So audio và cache với chương bằng `contentHash(ch)`, không dùng riêng `text_hash`.
- **Schema 14** (`store.ts`, 13 → 14): bảng `text_rules` (`scope`, `scope_key`, `kind` cat/che/thay/bo-qua), `text_issues`; cột `chapters.rules_hash`, `chapters.scan_key`. Quy tắc chỉ đổi bản gửi đọc, không sửa file trong `text/`.
- **Schema 15** (`store.ts`, 14 → 15, [spec](superpowers/specs/2026-12-29-cau-hinh-chung-normalize-design.md)): `text_rules.scope` thêm `chung` (`scope_key` rỗng); `settings.text_switches` và `stories.text_switches` (JSON năm công tắc `cat`, `che`, `dots`, `colon`, `lines`; thiếu khoá = bật ở cấp chung, = theo chung ở truyện); bảng `text_rules_off(story_id → stories ON DELETE CASCADE, kind, pattern)`; `stories.rules_off` cũ chuyển thành `cat`/`che` tắt rồi bị bỏ. `rules_hash` so bản đọc cuối (đã gộp sửa tay) tính với công tắc hiệu lực và với công tắc mặc định: giống thì tính như schema 14 (`NULL` khi quy tắc không đổi chữ), khác thì là hash của văn bản sau quy tắc cùng bản đọc cuối. `scan_key` gồm cả công tắc hiệu lực, nên mọi chương được quét lại nền một lần sau nâng cấp mà không đổi trạng thái audio. Không tăng `CHUNKER_VERSION` hay `BUILTIN_RULES_VERSION`. Lệnh chỉ đọc `textConfig`, `textImpact` nằm trong `READS`.
- **Schema 16** (`store.ts`, 15 → 16, [spec](superpowers/specs/2026-12-30-ai-de-xuat-quy-tac-design.md)): bảng `text_proposals` (khoá `(story_id, key)`, `story_id → stories ON DELETE CASCADE`): cụm, ý của AI (`giu`/`doc`/`sua`/`cat`), chữ thay, có chắc không, số chỗ, số chương, câu trích (JSON) và trạng thái `cho` (chờ duyệt) / `giu` (giữ nguyên) / `bo` (đã bỏ qua). Lần chạy sau không gửi lại cụm đã có dòng; thêm thành quy tắc thì dòng bị xoá. Nâng cấp không đổi quy tắc, bản đọc hay trạng thái audio. Lệnh chỉ đọc `textProposals`, `prepareProposals` nằm trong `READS`.
- **Nghe thử (7b)**: `previewMix` (`core/library/video.ts`) lấy chương đầu có audio trong khoảng, dựng 30 giây bằng `renderMixPreview` (`core/media/video.ts`) trong `.work/preview-<uuid>/`, trả về dữ liệu và xoá thư mục trong mọi trường hợp (nếu app chết giữa chừng thì `sweepWork` xoá nó, vì tên không phải id chương). Lệnh IPC `previewMix` nằm trong `READS`. Không ghi vào `out/` hay `video/`.
- **Mã hoá tiếng**: AAC chiếm gần hết thời gian dựng (luồng hình được chép thẳng), nên `renderVideo` chia phần tiếng thành đoạn 10 phút (`PART_MS`), mỗi đoạn một ffmpeg, chạy song song (`encodeParallelism`: nửa số luồng CPU, từ 1 đến 8; `runPool`). Đoạn được mở rộng thêm đệm đầu 1024 ms và đệm cuối 128 ms rồi bỏ các gói thừa bằng `-bsf:a noise=drop=…`, để biên đoạn khớp khung AAC và chỗ nối không lệch. `OUT_AAC_ARGS` dùng bộ mã hoá mặc định: `-aac_coder fast` bị bỏ vì trên giọng thật đo chậm hơn khoảng 20%; tốc độ đến từ việc chạy song song. Hai lớp lặp (video gốc, âm thanh nền) qua `aresample=…:async=1` để bám mốc thời gian, nên chỗ quay vòng không làm lệch dần. Tiến trình: mã hoá chiếm 75% (tổng độ dài các đoạn đã xong cộng phần dở, không bao giờ lùi), bước chép cuối 25%. Nghe thử (`renderMixPreview`) mã hoá mp3.
- **Tên file**: `Chương <from>–<to>` (số đệm 5 chữ số, gạch en dash), trùng thì thêm ` (2)`, ` (3)`…
- **Dọn**: `.work/video-<job>/` bị xoá khi job kết thúc; `sweepWork` xoá thư mục `video-*` của job không còn chạy.
- **E2e**: flow `scripts/e2e/flows/video.mjs` (file media tạo lúc chạy bằng `makeMedia` của `lib-tools.ts`, không commit file media).

### Giới hạn tốc độ TTS

Worker đọc `ttsLimits.<providerId>` của `config.json` ở mỗi lần bộ giới hạn quyết định và mỗi lần cổng kiểm tra (`worker.ts`, `rate-gate.ts`), đưa `concurrency` và `beforeCall` cho pipeline; số mới có hiệu lực ngay khi đang chạy. Khi phải chờ hơn 1 giây worker gửi sự kiện `limit-wait` (`provider`, `until`; `until = null` là hết chờ), controller giữ lại thành `queueStatus().limitWait` và xoá khi chương xong, lỗi hay hàng chờ dừng; thanh bên hiện dòng chờ từ đó. Lịch sử lượt gửi nằm ở `tts-history.json`, không đổi schema.
