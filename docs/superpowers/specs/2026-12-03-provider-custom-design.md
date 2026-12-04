# Provider custom: TTS và tạo ảnh theo chuẩn OpenAI

Ngày: 2026-12-03 · Thay phần "ba provider làm sẵn" của [nhiều provider TTS](2026-12-01-nhieu-provider-tts-design.md). Phần còn lại của spec đó vẫn giữ nguyên: giọng là cặp (provider, giọng), giọng mặc định, hộp xác nhận, xóa provider, `config.json`.

> Nối với provider custom (provider ảnh/văn bản dùng cho ảnh bìa và tóm tắt, khoá `ai` của `config.json`): xem [spec nối](2026-12-03-noi-anh-bia-provider-custom-design.md).

## Mục đích

Người dùng gọi TTS và tạo ảnh qua một gateway tương thích OpenAI chạy ở máy mình, ví dụ `http://localhost:20128/v1`. Gateway đó có hai endpoint:
- `/audio/speech`;
- `/images/generations`.

Ba provider làm sẵn (Azure, Google, OpenAI) không cho đổi địa chỉ, model hay tham số, nên không dùng được với gateway này.

Người dùng muốn:
- bỏ hết provider làm sẵn, chỉ giữ **Edge** vì nó miễn phí;
- tự khai báo **provider TTS custom** và **provider tạo ảnh custom**. Mỗi provider custom là một bộ tham số cho đúng hai lệnh curl mẫu dưới đây.

```
POST {baseUrl}/audio/speech         Authorization: Bearer {key}
{"model":"…","input":"…", …tham số thêm}            → byte audio

POST {baseUrl}/images/generations   Authorization: Bearer {key}
{"model":"ag/gemini-3.1-flash-image","prompt":"…","n":1,"size":"auto","quality":"auto",
 "background":"auto","image_detail":"high","output_format":"png","watermark":true,"prompt_extend":true}
```

**Đợt này chỉ làm phần cài đặt provider.** Provider ảnh được khai báo, kiểm tra và tạo ảnh thử được, nhưng chưa được dùng ở đâu khác trong app. Cách dùng ảnh (thumbnail, nền video, ai viết prompt…) sẽ có spec riêng.

## Mục tiêu / Không làm / Phản mục tiêu

**Mục tiêu**
- Edge vẫn luôn có sẵn, không xóa được, không cần cấu hình.
- Thêm, sửa và xóa được **nhiều** provider custom thuộc hai loại:
  - **TTS**: thay thế được Azure/Google/OpenAI ở mọi chỗ đang dùng provider TTS (worker, giọng mặc định, giọng riêng từng truyện, nghe thử, CLI);
  - **Tạo ảnh**: chỉ có trong Cài đặt, gồm kiểm tra kết nối và tạo ảnh thử.
- Mỗi provider custom có các trường:
  - tên hiển thị;
  - base URL;
  - API key (để trống được, vì gateway local có thể không cần key);
  - model;
  - **tham số thêm** dạng JSON, gộp vào body.
- Xóa code, test và tài liệu của Azure, Google và OpenAI. Dữ liệu cũ đang dùng chúng được chuyển về an toàn.

**Không làm (đợt này)**
- Dùng ảnh tạo ra ở bất kỳ đâu (thumbnail, nền video).
- Khuôn request tự do cho dịch vụ không theo chuẩn OpenAI (hướng B, xem bên dưới).
- Lệnh CLI để thêm hoặc sửa provider custom (vẫn chỉ cấu hình trong app, như spec trước).
- Tự lấy danh sách model hay giọng từ gateway.

**Phản mục tiêu**
- Đổi model hoặc tham số của provider mà cache chunk vẫn trả audio cũ (đọc bằng model cũ).
- Truyện đang dùng Azure/Google/OpenAI bị kẹt ở provider không còn tồn tại, chương lỗi mãi mà không có cách sửa trong app.
- Một provider ảnh xuất hiện ở chỗ chọn giọng, hoặc một provider TTS xuất hiện ở chỗ dành cho ảnh.
- Edge biến mất hoặc không chạy được khi không có provider custom nào.

## Các hướng đã cân nhắc

1. **Một loại provider "tương thích OpenAI", tạo được nhiều bản** ✅ (người dùng chọn)
   - Form gồm URL, key, model và JSON tham số thêm. Có hai loại: TTS và ảnh.
   - Khớp đúng hai curl mẫu, form đơn giản, tận dụng được `openai.ts` hiện có.
   - Đánh đổi: dịch vụ không theo chuẩn OpenAI thì không cắm được.
2. **Khuôn request tự do**
   - Người dùng gõ URL, header và body có chỗ trống (`{{input}}`, `{{prompt}}`), rồi chỉ cách đọc response.
   - Cắm được mọi dịch vụ, nhưng form khó điền, khó kiểm tra, và người dùng chưa cần.
   - Sau này có thể thêm như một loại provider thứ hai mà không đổi khung.
3. **Một gateway dùng chung**
   - Nhập URL và key một lần, rồi chọn model riêng cho TTS và cho ảnh.
   - Nhanh nhất cho trường hợp hiện tại, nhưng không trỏ TTS và ảnh sang hai nơi khác nhau được, trái với yêu cầu có hai loại provider riêng.

## Thiết kế

### 1. Cấu hình trong `config.json`

Provider custom vẫn nằm dưới `providers`, mỗi mục khóa theo **id**. Mục custom có trường `kind`. Edge không có mục.

```json
{
  "library": "D:\\Truyen",
  "providers": {
    "c-7f3k2a": {
      "kind": "tts", "label": "Gateway local",
      "baseUrl": "http://localhost:20128/v1", "apiKey": "sk-…",
      "model": "", "voices": ["alloy", "nova"], "maxChunkChars": 4000,
      "extra": { "response_format": "mp3" }
    },
    "c-p91xz0": {
      "kind": "image", "label": "Gemini ảnh",
      "baseUrl": "http://localhost:20128/v1", "apiKey": "sk-…",
      "model": "ag/gemini-3.1-flash-image",
      "extra": { "size": "auto", "quality": "auto", "output_format": "png", "watermark": true }
    }
  }
}
```

**Id**
- *(quyết định của Claude)* Dạng `c-` cộng 6 ký tự ngẫu nhiên `[a-z0-9]`, sinh khi tạo và không bao giờ đổi.
- Id là thứ được lưu trong `settings.provider` và `stories.provider`, và đi vào khóa cache. Vì vậy **đổi tên hiển thị không làm lệch gì**.

**Đọc và ghi**
- Vẫn đi qua `user-config.ts` và `providers/config.ts`, với ghi gộp, file tạm, quyền `0600` và từ chối file hỏng như hiện nay.
- `readProviderSettings` hiện chỉ giữ giá trị chuỗi. Nó đổi thành đọc và kiểm tra **cấu trúc có kiểu** cho mục custom:
  - `voices`: mảng chuỗi;
  - `maxChunkChars`: số;
  - `extra`: object.
- Mục thiếu `kind` hoặc có `kind` lạ (gồm các mục `azure`, `google`, `openai` cũ) bị **bỏ qua khi đọc**. Mục **không có `kind`** (các mục cũ) bị **xóa ở lần ghi kế tiếp**, để key cũ không nằm lại mãi.
- *(Đổi theo spec nối [2026-12-03-noi-anh-bia-provider-custom-design](2026-12-03-noi-anh-bia-provider-custom-design.md))* Mục có `kind` lạ (ví dụ `"text"` do nhánh nối thêm sau) được **giữ nguyên khi ghi**, chỉ bị bỏ qua khi đọc. Lần ghi chỉ đụng khóa `providers`; các khóa cấp cao khác (`library`, `ai`) giữ nguyên. Id mới tránh mọi khóa đang có trong `providers`, kể cả mục bị bỏ qua.
- *(Theo spec nối)* Provider ảnh: body luôn có `n: 1`, và `n` là khóa cấm của `extra` ảnh.

**Tham số thêm (`extra`)**
- Là một JSON object, gộp vào body trước các trường do app đặt.
- Không được chứa các khóa app tự quản:
  - TTS: `model`, `input`, `voice`, `speed`;
  - ảnh: `model`, `prompt`.
- Vi phạm thì báo `InputError` khi lưu, kèm tên khóa.
- JSON sai cú pháp hoặc không phải object thì báo lỗi ngay trong form.

### 2. Registry: Edge cố định, provider custom đọc từ file

- `base.ts` vẫn giữ registry cho **provider có code riêng**: `edge` và `fake`.
- Provider custom không đăng ký trước. `getProvider(name)` (`index.ts`) xử lý như sau:
  - tên là `edge` hoặc `fake`: dùng registry như cũ;
  - còn lại: đọc `providers[name]` trong `config.json`:
    - không có mục: `UnknownProviderError`, thông điệp tiếng Việt "Provider '<id>' không còn tồn tại. Hãy chọn giọng khác cho truyện.";
    - có mục nhưng `kind` khác `tts`: `UnknownProviderError`;
    - có mục, `kind` là `tts`: dựng `OpenAICompatibleTTS` từ mục đó.
- Ngay khi chương bắt đầu, cả hai lỗi trên đều là **lỗi cố định**: chương lỗi, hàng đợi không dừng. Đây là hành vi hiện có của provider chưa cấu hình.
- `getImageProvider(name)` làm tương tự cho `kind: "image"`. Đợt này chỉ Cài đặt gọi hàm này.
- `N2A_PROVIDER=fake` vẫn thay cho mọi provider TTS (gồm cả custom). *(quyết định của Claude)* Với provider custom, bản giả chỉ thay `synthesize` và `testConnection`, còn `listVoices` vẫn trả danh sách giọng đã cấu hình. Nhờ vậy `checkVoice` và e2e chạy được với giọng thật như `alloy`. Provider ảnh có thêm bản giả `FakeImageProvider`, trả về một PNG cố định khi `N2A_PROVIDER=fake`, để dùng cho e2e.
- Danh sách provider trả cho màn hình (`api.providers()`) gồm:
  - Edge (cố định, đứng đầu);
  - rồi các provider custom theo thứ tự trong file;
  - mỗi mục có `kind`.
- `DISPLAY_ORDER` và `ProviderField` theo provider bị bỏ. Form custom là cố định, như nhau cho mọi provider cùng loại.

### 3. `OpenAICompatibleTTS` (thay `openai.ts`)

Module `src/core/providers/openai-compatible.ts` gọi REST bằng `fetch` qua `http.ts` như hiện nay, không thêm dependency.

**`synthesize`**
- Gọi `POST {baseUrl}/audio/speech`. Header `Authorization: Bearer {apiKey}` chỉ gửi khi key không rỗng.
- Body = `{ ...extra, model, input }`, cộng thêm hai trường tùy điều kiện:
  - `voice`: chỉ có khi giọng đang dùng khác giọng đặc biệt `*` (xem mục Giọng);
  - `speed`: *(quyết định của Claude)* chỉ có khi `rate ≠ 1`, giá trị kẹp trong khoảng 0.25–4. Lý do: gateway có thể từ chối `speed`, và tốc độ mặc định thì không cần gửi.
- *(quyết định của Claude)* `response_format` mặc định là `"mp3"` khi `extra` không đặt. Định dạng của byte trả về được **nhận theo nội dung**:
  - có header `RIFF`: wav;
  - ID3 hoặc frame sync: mp3;
  - khác: `PermanentProviderError` "Gateway trả về định dạng audio không hỗ trợ (chỉ nhận mp3/wav)".
- `model` rỗng thì vẫn gửi `"model":""`, đúng như curl mẫu.

**Giọng**
- Lấy từ danh sách `voices` người dùng nhập.
- Danh sách rỗng thì provider có đúng một giọng, id `*`, tên "Giọng mặc định của model". Khi đó app không gửi trường `voice`.
- `listVoices` trả danh sách này, mọi giọng đều có `language: "vi"`, `gender: null`. Bộ lọc ngôn ngữ của app không loại giọng custom nào.

**Các phần còn lại**
- `maxChunkChars`: lấy từ cấu hình, mặc định 4000, cho phép trong khoảng 200–10000.
- Mốc thời gian câu: không có, pipeline tự chia.
- `testConnection`: *(quyết định của Claude)* gọi `synthesize` một câu ngắn ("Xin chào.") với giọng đầu tiên. Lý do: `GET /models` chỉ chứng minh key đúng, không chứng minh model và tham số chạy được. Lần gọi thử có tốn một chút phí, đổi lại biết chắc là chạy.
- Phân loại lỗi: giữ nguyên `http.ts`.

**Khóa cache chunk**
- Hiện khóa là `provider.name + cacheKeyPart(settings) + text`.
- `TTSProvider` có thêm trường tùy chọn `cacheTag`. Với provider custom, giá trị này là băm của `{ baseUrl, model, extra }`, không gồm key và tên hiển thị.
- Pipeline đưa `cacheTag` vào khóa cache. Nhờ vậy đổi model hay tham số thì không dùng lại audio cũ.
- Edge không có `cacheTag`, nên khóa cũ của Edge giữ nguyên và cache hiện có không bị bỏ.

**Đánh dấu "lệch"**
- *(quyết định của Claude)* Sửa model hay tham số của một provider **không** đánh dấu lệch các video đã làm. Lý do: lệch chỉ theo cặp (provider, giọng) và tốc độ như hiện nay. Theo cả cấu hình provider thì phải lưu băm cấu hình vào từng chương.
- Hộp sửa provider ghi rõ: "Đổi model hoặc tham số chỉ áp dụng cho chương làm sau; video đã có không bị đánh dấu làm lại."
- Nếu người dùng cần đúng giọng mới cho cả truyện, họ tạo provider mới rồi đổi giọng truyện. Khi đó cơ chế lệch có sẵn sẽ chạy.

### 4. Provider ảnh: `OpenAICompatibleImage`

- Interface mới `ImageProvider` nằm trong `base.ts` (hoặc file riêng `image-base.ts`), không dính vào `TTSProvider`:
  - `generate(prompt, signal) → { data: Uint8Array, format: "png" | "jpeg" | "webp" }`;
  - `testConnection(signal)`.
- `generate`:
  - gọi `POST {baseUrl}/images/generations` với body `{ ...extra, model, prompt }`;
  - đọc phần tử đầu của `data[]`: có `b64_json` thì giải mã; có `url` thì tải ảnh từ URL đó (main/core tải, không phải renderer);
  - định dạng ảnh nhận theo nội dung (PNG, JPEG, WebP), không theo `output_format`.
- `testConnection`: *(quyết định của Claude)* gọi `GET {baseUrl}/models` có xác thực, vì tạo ảnh chậm và tốn phí hơn TTS nhiều.
  - Kết quả 2xx: thành công.
  - 401/403: lỗi key.
  - 404/405 (gateway không có `/models`): vẫn coi là **kết nối được**, kèm ghi chú "Gateway không có /models nên chưa kiểm tra được key và model. Hãy bấm Tạo ảnh thử."
  - Việc tạo ảnh thật dành cho nút **Tạo ảnh thử**, người dùng tự bấm. Tạo ảnh thử thành công cũng tính là một lần kiểm tra thành công để được lưu.
- Timeout của request tạo ảnh dài hơn TTS. *(quyết định của Claude)* Đặt 120 giây.

### 5. Chuyển dữ liệu cũ (Azure / Google / OpenAI)

**Database**
- Thêm một bước migration mới vào cuối `MIGRATIONS`, chạy một lần:
  - truyện có `provider IN ('azure','google','openai')` đổi `provider = NULL, voice = NULL`, tức về theo mặc định. Tốc độ riêng của truyện giữ nguyên;
  - nếu `settings.provider` thuộc ba provider đó, đặt về `edge` + `vi-VN-HoaiMyNeural` (giọng mặc định ban đầu của app).
- Video đã có của các truyện này sẽ bị đánh dấu **lệch** theo cơ chế sẵn có. Người dùng thấy cảnh báo lệch ở từng chương và tự quyết làm lại. Đây là chỗ người dùng được báo qua giao diện, không có hộp xác nhận riêng: provider đã bị bỏ, không có lựa chọn nào khác.
- *(quyết định của Claude)* Migration không hỏi gì, nhưng để lại một thông báo cho người dùng:
  - Cùng migration thêm cột `settings.notice TEXT` (null = không có gì). Migration ghi nội dung thông báo vào đó, tính bằng SQL ngay trong bước migration:
    - "N truyện dùng Azure/Google/OpenAI đã chuyển về giọng mặc định." khi N > 0;
    - "Giọng mặc định (Azure/Google/OpenAI) đã đổi về Edge · vi-VN-HoaiMyNeural; M truyện theo mặc định sẽ đọc bằng giọng này." khi giọng mặc định bị đổi. M là số truyện đang theo mặc định;
    - có thể có cả hai câu. Không có gì bị chuyển thì để null.
  - Thông báo thuộc về **thư viện**, hiện một lần. Chương trình nào mở thư viện trước thì hiện và xóa nó: app hiện bằng toast cảnh báo, CLI in ra stderr (không in vào `--json`).

**`config.json`**
- Mục cũ bị bỏ qua khi đọc và xóa ở lần ghi kế tiếp (xem mục 1).

### 6. Màn Cài đặt

Mục **Provider** tách thành hai nhóm:

```
Provider đọc (TTS)                                  [+ Thêm provider TTS]
┌───────────────────────────────────────────────────────────────┐
│ Edge (miễn phí)        Sẵn sàng                  [Giọng]      │
│ Gateway local          Đã cấu hình               [Sửa] [Xóa]  │
└───────────────────────────────────────────────────────────────┘

Provider tạo ảnh                                    [+ Thêm provider ảnh]
┌───────────────────────────────────────────────────────────────┐
│ Gemini ảnh             Lỗi kết nối               [Sửa] [Xóa]  │
└───────────────────────────────────────────────────────────────┘
```

**Hộp provider TTS custom** (thêm và sửa dùng chung):

```
┌ Provider TTS ──────────────────────────────────────────┐
│ Tên         [Gateway local                 ]           │
│ Base URL    [http://localhost:20128/v1     ]           │
│ API key     [••••••••••••       ] (để trống = giữ key cũ) │
│ Model       [                              ]           │
│ Giọng       [alloy, nova                   ]           │
│             (để trống = giọng mặc định của model)      │
│ Độ dài chunk tối đa [4000]                             │
│ Tham số thêm (JSON)                                    │
│ ┌────────────────────────────────────────────┐         │
│ │ {"response_format":"mp3"}                  │         │
│ └────────────────────────────────────────────┘         │
│ [Kiểm tra kết nối]  ✓ Kết nối được                     │
│                                                        │
│ Giọng: alloy [▶ Nghe thử] [★ Đặt làm mặc định]         │
│        nova  [▶ Nghe thử]                              │
│                                       [Hủy]  [Lưu]     │
└────────────────────────────────────────────────────────┘
```

- **Kiểm tra kết nối**, **nghe thử**, **đặt làm mặc định**, "lưu chỉ khi kiểm tra thành công" (cùng nút "Lưu dù chưa kiểm tra được") và luồng **xóa provider**: tất cả giữ nguyên như spec trước. Chúng chạy trên giá trị **đang gõ**.
- Key không bao giờ được gửi ngược ra màn hình. Ô key để trống khi sửa nghĩa là giữ key đã lưu.
- *(quyết định của Claude)* Có nút **Xóa key** cạnh ô key khi đã có key lưu. Bấm thì lần lưu kế tiếp ghi key rỗng (cho gateway không cần key).
- Sau khi lưu provider mới, provider đó xuất hiện trong danh sách giọng của `StoryDialog` và trong luồng chọn giọng mặc định.
- Bỏ một giọng khỏi ô "Giọng" mà giọng đó đang là mặc định hoặc đang được truyện dùng: *(quyết định của Claude)* **cho lưu**. Các chương đó sẽ lỗi khi chạy nếu gateway không nhận giọng ấy. Lý do: app không biết gateway còn nhận giọng đó hay không. Hộp hiện cảnh báo trước khi lưu, kèm số truyện đang dùng giọng đó.

**Hộp provider ảnh**: cùng các trường, trừ "Giọng" và "Độ dài chunk". Có thêm:

```
│ Prompt thử  [A cute cat wearing a hat        ]         │
│ [Tạo ảnh thử]                                          │
│ ┌──────────────┐                                       │
│ │   (ảnh)      │  1024×1024 · png · 3,2 s              │
│ └──────────────┘                                       │
```

- Ảnh thử được trả về renderer dưới dạng `data:` URL. CSP đã cho `img-src data:`. Ảnh không được lưu xuống đĩa.
- Xóa provider ảnh chỉ cần xác nhận đơn giản, vì chưa có gì dùng nó.

### 7. API main / IPC

**Đổi**
- `providers()` trả `{ id, kind, label, builtin, configured, values }`. `values` gồm mọi trường trừ key, cộng cờ `hasKey`.

**Thêm**
- `createProvider(kind, draft)`: trả id mới.
- `testProvider(id | null, kind, draft)`: `id` null nghĩa là provider chưa lưu.
- `generateTestImage(id | null, draft, prompt)`.

**Giữ, nhận thêm draft**
- `saveProvider(id, draft)`.
- `previewVoice`.
- `previewRemoveProvider` / `removeProvider`. Với provider ảnh, `previewRemoveProvider` luôn trả về không có truyện nào.

Các thay đổi đi qua `src/main/api.ts`, `src/shared/ipc.ts` và `src/renderer/src/api.ts`.

### 8. CLI

- `n2a voices --provider <id>`, `convert --provider <id>`, `run --provider <id>`, `defaults set --provider <id>` và `story set --provider <id>` nhận id provider custom, ngoài `edge`.
- *(quyết định của Claude)* `n2a voices` không có `--provider` thì liệt kê giọng của mọi provider TTS đã cấu hình, mỗi giọng kèm id provider. `--json` thêm trường `provider`.
- Cập nhật `docs/cli-json.md`.

### 9. Ranh giới, xóa code cũ

- Xóa:
  - `azure.ts`, `google.ts`, `openai.ts`;
  - các test của chúng, gồm cả `*.network.test.ts`;
  - biến môi trường `N2A_AZURE_*`, `N2A_GOOGLE_KEY`, `N2A_OPENAI_KEY` khỏi tài liệu.
- Có thêm `openai-compatible.network.test.ts`. Test này chạy `providerContract` với `N2A_OAI_BASE_URL`, `N2A_OAI_KEY` và `N2A_OAI_MODEL`, và tự bỏ qua khi thiếu biến.
- `repo.test.ts` giữ quy tắc "không SDK, chỉ `fetch`".

### 10. Test

**Unit**
- Đọc và ghi mục custom: bỏ qua mục không có `kind`, xóa mục cũ khi ghi, kiểm tra `extra` (khóa cấm, JSON sai).
- `getProvider`:
  - id không tồn tại;
  - nhầm `kind`;
  - `N2A_PROVIDER=fake`.
- `OpenAICompatibleTTS` với `fetch` giả:
  - body gộp đúng;
  - không gửi `voice` khi giọng là `*`;
  - không gửi `speed` khi `rate = 1`;
  - không có header Authorization khi key rỗng;
  - nhận wav/mp3 theo nội dung;
  - qua `providerContract`.
- `OpenAICompatibleImage`: phân tích response `b64_json` và `url`, nhận định dạng ảnh, timeout.
- Khóa cache đổi khi model hoặc `extra` đổi, và giữ nguyên với Edge.
- Migration: truyện và settings dùng azure/google/openai về đúng trạng thái.

**Controller**: các lệnh API mới, với provider giả.

**E2E**: thêm một provider TTS custom, kiểm tra kết nối, nghe thử, đặt làm mặc định; thêm một provider ảnh, tạo ảnh thử (fake).

### 11. Tài liệu

Cập nhật:
- `AGENTS.md`: mục Providers và biến môi trường network test;
- `docs/thiet-ke-he-thong.md`;
- `docs/nghiep-vu.md`: provider custom, khóa cache gồm cấu hình provider, quy tắc không đánh dấu lệch khi sửa provider;
- `docs/cli-json.md`;
- roadmap.

Ghi chú ở đầu spec 2026-12-01 rằng phần provider làm sẵn đã được thay bằng spec này.

## Để lại cho người xây dựng

- Tên module và tên hàm cụ thể, cách tách `base.ts`.
- Cách sinh id ngẫu nhiên, miễn tránh trùng id đã có.
- Cách vẽ form chi tiết, theo `styles.css` và các lớp dùng chung hiện có.
- Câu chữ tiếng Việt của các thông báo lỗi chưa ghi ở trên.
