> **Đã thay một phần (2026-12-03):** ba provider làm sẵn Azure, Google và OpenAI đã bị bỏ và thay bằng provider custom tương thích OpenAI, xem [provider custom](2026-12-03-provider-custom-design.md). Phần còn lại (giọng là cặp provider + giọng, giọng mặc định, hộp xác nhận, xóa provider, `config.json`) vẫn giữ.

# Nhiều provider TTS: cấu hình, chọn giọng, đổi giọng mặc định

Ngày: 2026-12-01 · Mở rộng mục "Provider TTS dự phòng" ở [roadmap](2026-11-30-n2a-roadmap-design.md) (bảng giai đoạn, dòng "Sau").

## Mục đích

Hiện tại app và CLI chỉ đọc bằng **edge-tts**. Đây là dịch vụ miễn phí nhưng không chính thức, có thể bị chặn hoặc bị giới hạn. Người dùng muốn vào **Cài đặt** để thêm các dịch vụ đọc khác, kiểm tra xem chúng có chạy không, nghe thử giọng, rồi chọn một giọng (thuộc bất kỳ provider nào) làm **giọng mặc định**. Khi đổi giọng mặc định, người dùng tự quyết truyện nào đi theo giọng mới và truyện nào giữ giọng cũ.

## Mục tiêu / Không làm / Phản mục tiêu

**Mục tiêu**
- Có khung chung để cấu hình provider, cùng ba provider mới: **Azure AI Speech**, **Google Cloud TTS** và **OpenAI TTS**.
- **Edge luôn có sẵn, không xóa được** và không cần cấu hình.
- Mỗi provider trong Cài đặt có:
  - nút **Kiểm tra kết nối**;
  - **danh sách giọng** dùng được;
  - nút **Nghe thử** cho từng giọng;
  - nút **Đặt làm mặc định** cho một giọng.
- Khi đổi giọng mặc định, hiện **hộp xác nhận**:
  - liệt kê các truyện đang theo mặc định, có checkbox **Chọn tất cả**;
  - truyện được tích sẽ theo giọng mới;
  - truyện không tích sẽ được ghim vào giọng mặc định cũ (cả provider lẫn giọng), không còn ở chế độ "mặc định".
- Mỗi truyện chọn được giọng riêng thuộc bất kỳ provider nào đã cấu hình.
- CLI (`n2a run`, `n2a voices`, `n2a convert`) dùng được các provider đã cấu hình trong app.

**Không làm (đợt này)**
- Các provider FPT.AI, Vbee, ElevenLabs, Viettel AI, Zalo AI.
- Tự chuyển sang provider khác khi provider đang dùng lỗi.
- Lệnh CLI để nhập hoặc sửa key (key chỉ cấu hình trong app).
- Mã hóa key.
- Chỉnh cao độ (pitch) hay âm lượng trong giao diện.
- Ước tính chi phí.

**Phản mục tiêu.** Những điều sau mà xảy ra thì coi như thất bại, dù tính năng chạy được:
- Key nằm trong thư mục thư viện.
- Chương đã có video bị đánh dấu lệch mà người dùng không được báo trước.
- Truyện đang dùng giọng mặc định tự đổi giọng khi người dùng đã bỏ tích nó.
- Provider chưa cấu hình làm hỏng các truyện dùng provider khác.
- Edge biến mất hoặc không còn chạy được khi không có key nào.

## Bối cảnh: hiện trạng

- `src/core/providers/`:
  - Interface `TTSProvider` có `name`, `maxChunkChars`, `synthesize` và `listVoices`.
  - Registry chỉ đăng ký `edge` và `fake`. `index.ts` là nơi đăng ký.
- **App** chốt provider qua `N2A_PROVIDER` (mặc định là `edge`) ở `src/main/index.ts`. Cùng một provider được dùng cho:
  - worker (`worker-process.ts` nhận provider trong tin nhắn `start`);
  - `checkVoice`.
- **CLI** có cờ `--provider` ở `convert`, `voices` và `run`.
- **Database** chỉ lưu tên giọng, không lưu provider:
  - `settings.voice` và `stories.voice` (null = theo mặc định);
  - `chapters.video_provider` có được ghi nhưng không được so khi xét "lệch".
- Cache chunk đã có tên provider trong khóa (`pipeline.ts`).
- Khi gặp lỗi tạm thời liên tiếp (`EDGE_LIMIT`), worker tạm dừng hàng đợi với lý do `'edge'`.
- `StoryDialog` có danh sách cứng hai giọng Edge cộng một ô "giọng khác". Ô "Giọng" trong `SettingsScreen` là ô gõ tay.
- File cấu hình người dùng `config.json` (`core/library/config.ts`) chỉ chứa `library`. `writeConfiguredLibrary` **ghi đè cả file**.

## Các hướng đã cân nhắc

Chọn provider (người dùng chọn): làm khung chung cùng Azure, Google, OpenAI. Đây là những provider có tài liệu tốt và có gói dùng thử, đủ khác nhau để kiểm chứng khung. FPT.AI, Vbee, ElevenLabs để đợt sau. Amazon Polly bị loại vì không có tiếng Việt.

Nơi lưu cấu hình provider (key):

1. **File cấu hình người dùng** `config.json` (`%APPDATA%\n2a`) ✅ (người dùng chọn).
   - App và CLI cùng đọc một file. Key không đi theo thư viện.
   - Đánh đổi: key lưu dạng chữ thường trong thư mục cá nhân.
   - Sau này có thể nâng lên cách 3 mà không phải đổi các phần khác.
2. **Database của thư viện.** Thư viện mang theo đầy đủ cấu hình, nhưng key bị lộ nếu thư mục thư viện được đồng bộ lên cloud hoặc chia sẻ.
3. **Mã hóa bằng `safeStorage` của Electron.** An toàn nhất, nhưng CLI (chạy ngoài Electron) không giải mã được. Như vậy phá vỡ việc "CLI và app làm được như nhau".

## Thiết kế

### 1. Mô hình: giọng = cặp provider + giọng

Mọi chỗ trước đây chỉ có "giọng" giờ đều là cặp `(provider, voice)`.

**Migration mới** (thêm vào cuối `MIGRATIONS`, không sửa bước cũ):
- `settings.provider TEXT NOT NULL DEFAULT 'edge'`.
- `stories.provider TEXT`. Với dữ liệu cũ, truyện có `voice` khác null thì đặt `provider = 'edge'`.

**Bất biến:** `stories.provider` và `stories.voice` cùng null (theo mặc định) hoặc cùng khác null.

**`effective(story)`** trả về `{ provider, voice, rate }`, lấy từ truyện nếu truyện có giá trị, nếu không thì lấy từ `settings`.

**`reasonsFor`**: lý do `giong-toc-do` giờ so thêm `effective.provider` với `video_provider`. Chương cũ đều có `video_provider = 'edge'`, nên không chương nào bị lệch oan.

**`checkVoice(provider, voice)`** dùng đúng provider đó để lấy danh sách giọng:
- không lấy được danh sách: vẫn lưu nhưng kèm cảnh báo (như hiện nay);
- provider chưa cấu hình: báo lỗi `InputError` "Chưa cấu hình provider X".

### 2. Cấu hình provider (`config.json`)

**Định dạng.** Tất cả trường là tùy chọn. Edge không có mục riêng.

```json
{
  "library": "D:\\Truyen",
  "providers": {
    "azure":  { "key": "…", "region": "southeastasia" },
    "google": { "apiKey": "…" },
    "openai": { "apiKey": "…" }
  }
}
```

**Đọc và ghi** nằm trong một module core mới (ví dụ `core/providers/config.ts`, chỉ là I/O thuần, không phụ thuộc Electron):
- **Ghi luôn gộp** (đọc, sửa, rồi ghi lại), kể cả `writeConfiguredLibrary`. Ghi qua file tạm rồi đổi tên.
- Trên Linux/macOS, đặt quyền `0600`.

**Factory provider** đọc cấu hình này:
- `getProvider(name)` tạo Azure, Google hoặc OpenAI từ key trong file.
- Provider chưa cấu hình: báo lỗi `ProviderNotConfigured` (lỗi cố định) với thông điệp tiếng Việt "Chưa cấu hình provider Google. Vào Cài đặt › Provider để nhập key."
- `N2A_PROVIDER=fake` (dùng trong test e2e) vẫn phải chạy được: provider giả thay cho mọi provider (xem mục 7).

**Danh sách provider hiển thị** gồm Edge (cố định) và ba provider mới. Mỗi provider có một trong các trạng thái sau:
- "Chưa cấu hình";
- "Đã cấu hình";
- "Lỗi kết nối" (kết quả của lần kiểm tra gần nhất trong phiên, không lưu xuống đĩa).

### 3. Ba provider mới

Mỗi provider là một module riêng trong `src/core/providers/` (`azure.ts`, `google.ts`, `openai.ts`) và phải qua `providerContract`.

- **Ưu tiên gọi REST bằng `fetch`**, không thêm SDK. Nếu cần SDK thì SDK đó chỉ được import trong module của provider tương ứng. Thêm quy tắc này vào `src/boundaries/repo.test.ts`, giống quy tắc đang áp cho edge-tts.
- **Phân loại lỗi** theo hợp đồng có sẵn:
  - 401/403 và giọng không tồn tại: lỗi cố định;
  - 429, 5xx, lỗi mạng và timeout: lỗi tạm thời.
- **`listVoices("vi")`**:
  - **Azure:** endpoint `voices/list` của vùng đã cấu hình.
  - **Google:** `voices.list?languageCode=vi-VN`.
  - **OpenAI:** không có API liệt kê giọng, nên dùng **danh sách giọng cố định** trong code. `language` ghi là `vi` vì các giọng này đọc đa ngôn ngữ, và tên hiển thị ghi rõ "đa ngôn ngữ".
  - *(quyết định của Claude)* **Model của OpenAI nằm trong mã giọng**, ví dụ `gpt-4o-mini-tts/nova`, không phải một trường cấu hình. Nhờ đó, đổi model chính là đổi giọng: cache chunk, việc đánh dấu "lệch" và hộp xác nhận đều tự áp dụng, không cần thêm cột hay trường cấu hình nào.
  - *(quyết định của Claude)* **Azure** liệt kê cả các giọng `vi-VN` lẫn các giọng đa ngôn ngữ (`…MultilingualNeural`) đọc được tiếng Việt. Giọng đa ngôn ngữ ghi rõ "đa ngôn ngữ" và xếp sau giọng `vi-VN`. **Google** chỉ liệt kê `vi-VN`.
- **Tốc độ**: `rate` (1.0 là bình thường) được quy đổi riêng cho từng provider:
  - Azure: `<prosody rate>` trong SSML;
  - Google: `speakingRate`;
  - OpenAI: `speed`.
  - Giá trị nằm ngoài khoảng provider cho phép thì bị kẹp vào khoảng đó, không báo lỗi.
- **Mốc thời gian câu**: lấy khi provider có, nếu không thì để trống. Pipeline đã có sẵn cách chia theo số ký tự.
  - Lưu ý: REST của Azure **không** trả mốc thời gian. Chỉ SDK hoặc websocket mới có. Đợt này chấp nhận để trống.
- **`maxChunkChars`** chọn theo giới hạn của từng dịch vụ, chừa khoảng an toàn:
  - Google giới hạn 5000 **byte**, mà tiếng Việt UTF-8 tốn nhiều byte cho mỗi ký tự;
  - OpenAI giới hạn 4096 ký tự.
- **Kiểm tra kết nối**: thêm hàm tùy chọn `testConnection()` vào interface (hoặc làm hàm riêng trong khung). Mặc định gọi `listVoices`. Riêng OpenAI gọi một request nhẹ có xác thực, ví dụ `GET /v1/models`.

### 4. Worker và CLI

- **Worker** không còn nhận một provider cố định cho cả lượt chạy. Với mỗi chương, worker:
  - lấy `effective(story).provider`;
  - *(quyết định của Claude)* đọc lại `config.json` **trước mỗi chương**, để key vừa lưu hoặc provider vừa xóa có hiệu lực ngay, không cần khởi động lại worker. Bộ nhớ đệm provider (nếu có) được tạo lại khi cấu hình của provider đó thay đổi;
  - tạo provider qua factory;
  - ghi `video_provider` bằng tên thật.
- **Provider chưa cấu hình**: chương đó **lỗi** với thông điệp trên, hàng đợi **không** tạm dừng, các chương dùng provider khác vẫn chạy.
- **Tạm dừng khi lỗi tạm thời liên tiếp** (`EDGE_LIMIT`):
  - áp cho mọi provider;
  - `pause_reason` ghi tên provider;
  - giao diện ghi "Tạm dừng: Google lỗi liên tục".
  - *(quyết định của Claude)* Bộ đếm reset khi đổi provider giữa hai chương.
- Tin nhắn `start` của `worker-process.ts` và cờ `--provider` của `n2a run`:
  - còn tác dụng duy nhất là ghi đè (dùng cho `fake` trong test);
  - bình thường thì không truyền, worker theo cấu hình của từng truyện.
- **`n2a voices --provider google`** và **`n2a convert --provider google`** đọc key từ `config.json`.
- **`n2a defaults set`** và **`n2a story set`** thêm `--provider`. `--voice` mà không có `--provider` thì hiểu là provider hiện tại của mục đang sửa.
- *(quyết định của Claude)* **CLI không có hộp xác nhận:**
  - `defaults set` đổi giọng thì mọi truyện đang theo mặc định đi theo giọng mới (giữ hành vi hiện nay) và in ra số chương bị lệch;
  - thêm cờ `--keep <slug>` (lặp được) để ghim truyện vào giọng cũ.
- Cập nhật `docs/cli-json.md` cho các trường `provider` mới trong JSON.

### 5. Màn Cài đặt

Mục "Thiết lập mặc định" hiện có được tách làm hai.

**Mục "Giọng mặc định"**
- Hiện cặp đang dùng (provider + tên giọng) và ô **Tốc độ**.
- Luồng lưu tốc độ giữ nguyên (xác nhận số chương lệch).
- Đổi giọng làm ở mục Provider.

**Mục "Provider"**: một hàng cho mỗi provider (Edge luôn ở đầu, không có nút xóa).

```
Provider
┌──────────────────────────────────────────────────────────┐
│ Edge (miễn phí)          Sẵn sàng          [Giọng ▾]     │
│ Azure AI Speech          Đã cấu hình       [Sửa] [Xóa]   │
│ Google Cloud TTS         Chưa cấu hình     [Cấu hình]    │
│ OpenAI TTS               Lỗi kết nối       [Sửa] [Xóa]   │
└──────────────────────────────────────────────────────────┘
```

**Hộp cấu hình provider** (bấm Cấu hình hoặc Sửa; Edge chỉ có phần giọng):

```
┌ Google Cloud TTS ───────────────────────────────┐
│ API key  [••••••••••••••••]                     │
│ [Kiểm tra kết nối]  ✓ Kết nối được · 18 giọng   │
│                                                 │
│ Giọng (vi-VN)                    [Tìm…      ]   │
│ ○ vi-VN-Chirp3-HD-Aoede  Nữ   [▶ Nghe thử]      │
│ ● vi-VN-Neural2-A        Nữ   [▶ Nghe thử]  ★   │
│ ○ vi-VN-Neural2-D        Nam  [▶ Nghe thử]      │
│                                                 │
│        [Hủy]  [Lưu]  [Đặt giọng đã chọn làm mặc định] │
└─────────────────────────────────────────────────┘
```

**Kiểm tra kết nối**
- Chạy trên key **đang nhập**, chưa cần lưu.
- Thành công thì tải danh sách giọng. Thất bại thì hiện lý do bằng tiếng Việt (sai key, sai vùng, mất mạng).

**Lưu key**
- Chỉ được lưu khi lần kiểm tra gần nhất thành công.
- *(quyết định của Claude)* Có nút "Lưu dù chưa kiểm tra được" cho trường hợp mất mạng tạm thời.

**Nghe thử**
- Main gọi `synthesize` với câu mẫu cố định: "Xin chào, đây là giọng đọc thử của n2a."
- Trả byte audio về renderer, phát bằng một thẻ `<audio>` tạm (blob URL).
- Chỉ phát một mẫu một lúc. Bấm mẫu khác thì mẫu cũ dừng.
- Mẫu không đi qua cache chunk.

**Xóa provider**
- **Giọng mặc định đang dùng provider này**: bị chặn. Thông báo "Hãy chọn giọng mặc định thuộc provider khác trước khi xóa." *(quyết định của Claude: nếu không chặn thì sẽ không có giọng mặc định nào để chuyển truyện sang.)*
- **Không truyện nào dùng provider này**: hỏi xác nhận đơn giản rồi xóa.
- **Có truyện đang ghim giọng của provider này**: mở hộp xác nhận liệt kê các truyện đó và đề xuất chuyển tất cả sang **giọng mặc định**.

```
┌ Xóa provider Google Cloud TTS ──────────────────┐
│ Các truyện sau đang dùng giọng của Google:      │
│   God Eater   vi-VN-Neural2-A   12 chương sẽ làm lại │
│   Truyện B    vi-VN-Neural2-D    3 chương sẽ làm lại │
│                                                 │
│ Khi xóa, các truyện này sẽ chuyển sang dùng     │
│ giọng mặc định (Edge · vi-VN-HoaiMyNeural).     │
│                       [Hủy]  [Chuyển và xóa]    │
└─────────────────────────────────────────────────┘
```

- Hộp này **không có checkbox**: provider bị xóa thì không truyện nào giữ được giọng của nó.
- Bấm **Chuyển và xóa**:
  - trong **một giao dịch**, các truyện đó được đặt `stories.provider/voice = null` (theo mặc định), còn tốc độ riêng của truyện giữ nguyên;
  - sau đó gỡ mục provider khỏi `config.json`;
  - nếu bước ghi `config.json` lỗi, các truyện đã chuyển vẫn giữ nguyên (chúng vẫn chạy được bằng giọng mặc định). App báo lỗi để người dùng thử xóa lại.
- **Core** (`core/library`):
  - `previewRemoveProvider(name)` → `{ blockedByDefault, stories: [{ slug, name, voice, affectedChapters }] }`;
  - `moveStoriesToDefault(name)` chuyển các truyện của provider đó về mặc định.
  - Việc gỡ khỏi `config.json` nằm ở module cấu hình provider. Lệnh `api` gọi lần lượt hai bước.
- Video đã có của các truyện bị chuyển sẽ bị đánh dấu **lệch** như mọi lần đổi giọng. Con số này hiện ngay trong hộp, nên người dùng được báo trước.

**Giọng riêng của truyện.** `StoryDialog` thay danh sách cứng bằng:
- ô chọn "Theo mặc định";
- hoặc danh sách giọng nhóm theo provider đã cấu hình (gồm Edge);
- vẫn giữ ô gõ mã giọng tay khi không tải được danh sách.

### 6. Đổi giọng mặc định: hộp xác nhận

Mở khi bấm "Đặt … làm mặc định" mà cặp mới khác cặp hiện tại.

```
┌ Đổi giọng mặc định ─────────────────────────────┐
│ Cũ: Edge · vi-VN-HoaiMyNeural                   │
│ Mới: Google · vi-VN-Neural2-A                   │
│                                                 │
│ Truyện đang dùng giọng mặc định:                │
│ [✓] Chọn tất cả (5)                             │
│ [✓] God Eater           12 chương sẽ làm lại    │
│ [ ] Truyện B             3 chương sẽ làm lại    │
│ ...                                             │
│ Truyện không chọn sẽ giữ giọng cũ (Edge · HoaiMy). │
│                           [Hủy]  [Đổi giọng]    │
└─────────────────────────────────────────────────┘
```

**Nội dung hộp**
- Mặc định **tích tất cả**. "Chọn tất cả" là checkbox ba trạng thái.
- "N chương sẽ làm lại" là số chương đã có video của truyện đó sẽ bị lệch nếu nó đi theo giọng mới. Danh sách cuộn được khi có nhiều truyện.

**Khi bấm Đổi giọng**, trong **một giao dịch**:
- đổi `settings.provider/voice`;
- các truyện không tích được đặt `stories.provider/voice` bằng cặp cũ (tốc độ vẫn theo mặc định);
- các truyện được tích giữ null.

**Không có truyện nào theo mặc định**: bỏ qua hộp, đổi luôn.

**Core** (dùng chung cho app và CLI):
- `previewDefaultVoice({ provider, voice })` → `{ old, stories: [{ slug, name, affectedChapters }] }`.
- `setDefaults({ provider?, voice?, rate?, keep?: slug[] })`:
  - `keep` = các truyện ghim vào cặp cũ;
  - kiểm tra `keep` chỉ chứa truyện đang theo mặc định, slug lạ thì báo `InputError`.

Các lệnh tương ứng được thêm vào `src/main/api.ts`, `src/shared/ipc.ts` và `src/renderer/src/api.ts`.

### 7. Test

**Unit (core)**
- Migration trên dữ liệu cũ.
- `effective` và `reasonsFor` có provider.
- `setDefaults` với `keep`: truyện không tích được ghim, truyện tích đi theo.
- `previewDefaultVoice`.
- Đọc và ghi `config.json` theo kiểu gộp (đổi thư viện không làm mất key, và ngược lại).
- Factory báo lỗi khi provider chưa cấu hình.
- Worker chọn provider theo từng truyện. Provider thiếu cấu hình chỉ làm hỏng chương của nó.

**Provider**
- Mỗi provider có test dùng `fetch` giả: tạo request đúng, quy đổi tốc độ, phân loại lỗi, phân tích danh sách giọng.
- Có thêm `*.network.test.ts` chạy `providerContract` với key thật từ biến môi trường, tự bỏ qua khi không có key.

**Controller (`controller.test.ts`)**: các lệnh mới với provider giả.

**E2E**
- Mở Cài đặt, thấy Edge không xóa được.
- Với `N2A_PROVIDER=fake`, chạy được kiểm tra kết nối, nghe thử và đổi giọng mặc định qua hộp xác nhận.

### 8. Tài liệu

Cập nhật:
- `AGENTS.md`: cấu hình provider nằm ở `config.json`; quy tắc import SDK.
- `docs/thiet-ke-he-thong.md`: schema, module, luồng worker.
- `docs/nghiep-vu.md`: giọng là cặp provider + giọng; quy tắc ghim khi đổi mặc định.
- `docs/cli-json.md`.
- Roadmap: dòng "Sau" ghi đã làm Azure, Google, OpenAI.

## Để lại cho người xây dựng

- Chọn REST hay SDK cho từng provider (ưu tiên REST). Chọn endpoint, phiên bản API, và các cặp model/giọng cố định của OpenAI.
- Giá trị cụ thể của `maxChunkChars` và khoảng kẹp tốc độ cho từng provider.
- Cách bộ nhớ đệm provider trong worker, và cách đưa `testConnection` vào interface.
- Cách provider `fake` đóng vai các provider khác trong test e2e.
- Bố cục chi tiết, câu chữ thông báo và CSS (theo `styles.css` và quy tắc của spec giao diện phong cách A).
- Cách chia commit và thứ tự làm.
