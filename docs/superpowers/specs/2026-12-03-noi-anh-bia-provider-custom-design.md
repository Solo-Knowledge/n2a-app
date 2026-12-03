# Nối ảnh bìa AI với provider custom

Ngày: 2026-12-03 · Nối hai spec làm song song: [ảnh bìa truyện bằng AI](2026-12-03-anh-bia-ai-design.md) (gọi tắt **AB**) và [provider custom](2026-12-03-provider-custom-design.md) (gọi tắt **PC**).

## Mục đích

AB định nghĩa *tính năng cần gì* từ provider (`TextProvider`, `ImageProvider` trong `src/core/ai/`) nhưng chỉ có provider giả. PC định nghĩa *provider thật* (TTS và ảnh theo chuẩn OpenAI, cấu hình trong `config.json`) nhưng chưa nối vào đâu. Spec này chốt **hợp đồng giữa hai bên** để sau khi cả hai xong, nút "Tạo bằng AI" chạy được với provider ảnh custom mà không phải làm lại, và nêu cách lấp chỗ hở lớn nhất: **chưa ai định nghĩa provider văn bản** cho nút "Tóm tắt từ các chương".

## Mục tiêu / Không làm / Phản mục tiêu

**Mục tiêu**
- `getImageProvider()` của `core/ai` trả về một provider ảnh custom đã cấu hình, gói lại cho đúng hợp đồng AB (`count` ảnh, bytes đi qua được `importImage`).
- Người dùng chọn được **provider ảnh nào dùng cho ảnh bìa** khi có nhiều provider ảnh (mục 3).
- Thêm loại provider custom thứ ba, **văn bản** (`kind: "text"`, `POST /chat/completions`), để `getTextProvider()` có provider thật cho nút Tóm tắt (mục 4).
- Hai nhánh gộp vào `main` theo thứ tự đã định, xung đột được giải theo bảng ở mục 7.

**Không làm**
- Đổi hành vi TTS của PC, đổi UI hộp thoại Tạo ảnh bìa của AB.
- Ô chọn provider ngay trong hộp Tạo ảnh bìa, tham số `--provider` cho `story cover` / `story summarize`.
- Ép `size` khi tạo ảnh bìa.
- Provider không theo chuẩn OpenAI, Claude API, đăng nhập ChatGPT.
- Lệnh CLI để cấu hình provider (PC đã loại).

**Phản mục tiêu**
- Bấm "Tạo ảnh" một lần mà bị tính tiền nhiều hơn số ảnh đã chọn (do `n` trong `extra`, hoặc do tự thử lại).
- Ảnh WebP từ gateway làm "Tạo ảnh" báo lỗi chung chung "AI không trả về ảnh dùng được".
- Xóa provider ảnh đang dùng cho ảnh bìa mà nút Tạo ảnh báo lỗi khó hiểu (id cũ).
- Lần ghi `config.json` của PC xóa mất lựa chọn provider cho ảnh bìa hoặc mục provider văn bản.

## 1. Chỗ chồng và chỗ hở giữa AB và PC

| # | Chỗ | AB nói | PC nói | Hệ quả nếu không chốt |
|---|---|---|---|---|
| H1 | **Provider văn bản** | Cần `TextProvider.complete(prompt)` để tóm tắt | Chỉ có `kind` `tts` và `image` | Nút Tóm tắt luôn báo "Chưa cấu hình" ngoài chế độ fake |
| H2 | Tên trùng | `core/ai`: `ImageProvider`, `getImageProvider(env)`, `FakeImageProvider` | `core/providers`: `ImageProvider`, `getImageProvider(name)`, `FakeImageProvider`, hai chữ ký khác nhau | `api.ts` import nhầm, merge khó đọc |
| H3 | Hợp đồng trả về | `generate(prompt, {count, signal}) → Uint8Array[]` | `generate(prompt, signal) → {data, format}` (một ảnh) | Cần lớp chuyển đổi |
| H4 | Số ảnh | `count` 1..4 | `extra` được chứa `n`, PC chỉ đọc `data[0]` | `n: 4` trong `extra` × `count` 2 = trả tiền 8 ảnh, dùng 2 |
| H5 | Chọn provider ảnh | `getImageProvider()` không nhận tên, "cách lưu do spec cấu hình quyết" | Cho nhiều provider ảnh, không có khái niệm "provider mặc định" | Không biết dùng cái nào |
| H6 | Định dạng | Ảnh phải qua `probeImage` (chỉ JPG/PNG/GIF) | Nhận PNG/JPEG/**WebP** theo nội dung; `output_format` nằm trong `extra` | Ảnh WebP bị bỏ, báo "không có ảnh dùng được" |
| H7 | Thử lại | Tạo ảnh không tự thử lại; tóm tắt thử lại khi `retrySafe` | Phân loại lỗi giữ nguyên `http.ts` (không tự thử lại bên trong) | Khớp, chỉ cần giữ: không lớp nào tự thử lại khi tạo ảnh |
| H8 | `N2A_PROVIDER=fake` | Getter `core/ai` trả provider giả | Fake thay `generate` của provider ảnh custom | Hai bản giả; cần chốt cái nào thắng |
| H9 | Lỗi id cũ | `aiCall` chỉ đổi `ProviderError` → `ProcessingError` | Id không còn → `UnknownProviderError` (**không** kế thừa `ProviderError`) | Lỗi lọt qua thành lỗi lạ |
| H10 | Cấu hình bị xóa | — | Mục trong `providers` có `kind` lạ bị **xóa khi ghi** | Nếu PC merge trước nhánh nối, mục `kind: "text"` (và lựa chọn, nếu đặt trong `providers`) bị PC xóa ở lần ghi kế tiếp. Giải: mục 2.1, quy tắc "chỉ xóa mục không có `kind`" |
| H11 | Migration | Migration 5 = `stories.description` (đã commit), test hạ cấp ghi cứng `user_version = 3/4` | Thêm 1 migration (dữ liệu Azure/Google/OpenAI + `settings.notice`) | Test hạ cấp của bên này chạy lại migration bên kia → "duplicate column" |
| H12 | Kích thước ảnh | Prompt ghi "16:9" | `extra.size` do người dùng đặt (ví dụ `"auto"`, có thể `"1024x1024"`) | Ảnh bìa vuông dù prompt ghi 16:9 |
| H13 | Ranh giới | `core/ai` không import `core/library` | `core/providers` không import `core/library` | `core/ai` → `core/providers` hợp lệ theo `scan.ts`; chiều ngược lại phải cấm để tránh vòng |

## 2. Hợp đồng

### 2.1 Phía PC export (`src/core/providers/`)

Đổi tên để không trùng `core/ai` (H2). PC giữ nguyên ngữ nghĩa, chỉ đổi tên:

```ts
// image-base.ts (hoặc base.ts)
export type GeneratedImage = { data: Uint8Array; format: "png" | "jpeg" | "webp" };
export interface ImageGenerator {
  readonly id: string;
  /** Một lần gọi /images/generations với n = 1. Không tự thử lại. Huỷ được bằng signal. */
  generate(prompt: string, signal?: AbortSignal): Promise<GeneratedImage>;
  /** `note`: điều chưa kiểm tra được (gateway không có /models), không thì null. */
  testConnection(signal?: AbortSignal): Promise<{ note: string | null }>;
}
export class FakeImageGenerator implements ImageGenerator { /* PNG cố định */ }

// index.ts
/** Id không có, hoặc kind ≠ "image": UnknownProviderError. N2A_PROVIDER=fake: FakeImageGenerator. */
export function getImageGenerator(id: string, env?: Env): ImageGenerator;

// config.ts
export type CustomKind = "tts" | "image";            // một hằng duy nhất; nhánh nối thêm "text" ở đúng chỗ này
export const CUSTOM_KINDS: readonly CustomKind[];
export type CustomProviderEntry = { id: string; kind: CustomKind; label: string; baseUrl: string;
  model: string; extra: Record<string, unknown>; hasKey: boolean /* …các trường riêng từng kind */ };
/** Mục custom hợp lệ theo thứ tự trong file; lọc theo kind nếu có. Không trả key. */
export function listCustomProviders(kind?: CustomKind, env?: Env): CustomProviderEntry[];
```

Quy tắc PC cần giữ:
- **`n` do app quản lý** với provider ảnh (H4): body là `{ ...extra, model, prompt, n: 1 }`; `n` vào danh sách khóa cấm của `extra` ảnh (cùng `model`, `prompt`), báo `InputError` khi lưu. Mẫu `config.json` trong PC bỏ `"n": 1` khỏi `extra`.
- `generate` tự tải ảnh khi response có `url` (trong cùng lời gọi, cùng `signal`), giới hạn **20 MB** *(quyết định của Claude)*. Tải URL lỗi tạm thời thì thử lại tối đa 1 lần: bước này không tốn tiền tạo ảnh.
- Không lớp nào trong `core/providers` tự thử lại `POST /images/generations` (H7).
- Lần ghi `config.json` chỉ sửa khóa `providers`; khóa cấp cao khác (`library`, `ai`) giữ nguyên (đã đúng nhờ `{ ...cur, providers }`, cần test giữ).
- **Chỉ xóa khi ghi những mục không có `kind`** (các mục `azure`, `google`, `openai` cũ đều không có `kind`). Mục có `kind` lạ (ví dụ `"text"` do bản mới hơn ghi) thì **bỏ qua khi đọc** (không hiện trong Cài đặt, `getProvider` coi như không có) nhưng **giữ nguyên khi ghi**. Đây là đổi nhỏ so với PC mục 1 ("kind lạ bị xóa ở lần ghi kế tiếp"): mục tiêu "key cũ không nằm lại mãi" vẫn đạt, vì key cũ chỉ nằm trong các mục không có `kind`. Lý do: nếu mở `config.json` bằng một bản n2a cũ hơn (hoặc PC đã merge mà nhánh nối chưa merge), provider văn bản của người dùng không bị mất.
- Sinh id mới thì tránh **mọi** khóa đang có trong `providers`, kể cả mục bị bỏ qua khi đọc.
- `core/providers` **không import `core/ai`** (H13).

### 2.2 Phía AB export (`src/core/ai/`)

Giữ đúng như plan AB, cộng hai điểm:

```ts
export interface TextProvider { complete(prompt: string, opts?: { signal?: AbortSignal }): Promise<string> }
export interface ImageProvider { generate(prompt: string, opts: { count: number; signal?: AbortSignal }): Promise<Uint8Array[]> }
export class AiNotConfigured extends InputError {}
export function getTextProvider(env?: Env): TextProvider;
export function getImageProvider(env?: Env): ImageProvider;
```

- `env.N2A_PROVIDER === "fake"` được xét **trước** khi đọc `config.json`: trả `FakeTextProvider` / `FakeImageProvider` của `core/ai` (H8). Nhờ vậy test và e2e không cần cấu hình provider nào. `FakeImageGenerator` của PC chỉ dùng cho nút "Tạo ảnh thử" trong Cài đặt.
- Việc đọc `config.json` để chọn provider chỉ nằm trong `src/core/ai/index.ts` (một hàm `resolveImage(env)` / `resolveText(env)`), gọi `listCustomProviders` và `getImageGenerator` của PC.
- `Library` nhận provider qua `LibraryOptions.imageProvider` / `textProvider`. CLI và `main/index.ts` truyền `() => getImageProvider(env)` giống cách đang truyền `voiceProvider: (name) => getProvider(name, env)`, để `N2A_CONFIG_DIR` của test có hiệu lực.

### 2.3 Lớp nối (giai đoạn 2, trong `src/core/ai/`)

```ts
/** Gói một ImageGenerator thành ImageProvider của AB. */
class GatewayImageProvider implements ImageProvider {
  constructor(gen: ImageGenerator);
  generate(prompt, { count, signal }): Promise<Uint8Array[]>;
}
```

- Gọi `gen.generate(prompt, signal)` **tuần tự** `count` lần *(quyết định của Claude)*: huỷ giữa chừng thì không gửi các lần sau, nên không tốn thêm tiền; gateway local thường không chịu nhiều yêu cầu tạo ảnh song song.
- Lần thứ k lỗi: k = 1 thì ném lỗi; k > 1 thì dừng và trả các ảnh đã có (AB cho phép trả ít hơn `count`). Không gọi bù.
- Ảnh WebP (H6): `GatewayImageProvider` trả nguyên bytes; việc đổi sang PNG nằm ở **`Library.storeCoverImage`** (nhánh AB đã gom bước kiểm tra ảnh vào hàm này, và chỉ `core/library` có `tools` ffmpeg). Bytes bắt đầu bằng `RIFF….WEBP` thì `webpToPng(tools, bytes, signal)` (mới, ở `src/core/media/ffmpeg.ts`: `ffmpeg -f webp_pipe -i - -frames:v 1 -c:v png -f image2pipe -`) rồi mới `probeImage`. Chuyển lỗi thì bỏ ảnh đó như ảnh hỏng. `probeImage` / `importImage` **không đổi**: thumbnail AI vẫn chỉ là JPG/PNG/GIF.
- `UnknownProviderError` (id cũ, H9) đổi thành `AiNotConfigured` ngay trong `resolveImage` / `resolveText` (`src/core/ai/index.ts` trên nhánh AB: chỗ nối duy nhất, hiện chỉ ném `AiNotConfigured`). Lý do: `Library.aiCall` chỉ đổi `ProviderError` thành `ProcessingError`, lỗi khác ném nguyên.

```ts
/** Gói một TextGenerator (provider kind "text", mục 4) thành TextProvider của AB. Không tự thử lại: việc đó là withSafeRetry của AB. */
class GatewayTextProvider implements TextProvider {
  constructor(gen: TextGenerator);
  complete(prompt, { signal }): Promise<string>;
}
```

**Chọn provider** (`resolveImage(env)` dùng `ai.coverImage` + `kind: "image"`; `resolveText(env)` dùng `ai.summaryText` + `kind: "text"`; cùng một hàm chung):
1. Đọc id trong khóa `ai` tương ứng. Có và id còn là provider đúng `kind` thì dùng.
2. Không có, hoặc id không còn, hoặc id trỏ sang provider khác `kind`: nếu có **đúng một** provider thuộc `kind` đó thì dùng nó.
3. Còn lại: `AiNotConfigured`, với thông báo tùy trường hợp:
   - không có provider: "Chưa cấu hình provider tạo ảnh trong Cài đặt." / "Chưa cấu hình provider văn bản (tóm tắt) trong Cài đặt." (giữ đúng câu của AB);
   - có nhiều nhưng chưa chọn: "Có nhiều provider tạo ảnh. Vào Cài đặt › Provider tạo ảnh và bấm "Dùng cho ảnh bìa" ở một provider." / tương tự với "Provider văn bản" và "Dùng để tóm tắt".

Lựa chọn không bao giờ được ghi tự động: bước 2 chỉ là cách đọc. Nhờ vậy thêm provider thứ hai thì người dùng thấy ngay cần chọn, thay vì app lặng lẽ giữ cái đầu.

### 2.4 Hình dạng `config.json` sau khi nối

```json
{
  "library": "D:\\Truyen",
  "providers": {
    "c-7f3k2a": { "kind": "tts",   "label": "Gateway local", "baseUrl": "…", "apiKey": "…", "model": "", "voices": [], "maxChunkChars": 4000, "extra": {} },
    "c-p91xz0": { "kind": "image", "label": "Gemini ảnh",    "baseUrl": "…", "apiKey": "…", "model": "ag/gemini-3.1-flash-image",
                  "extra": { "size": "auto", "quality": "auto", "output_format": "png" } },
    "c-t02kd9": { "kind": "text",  "label": "Gateway chat",  "baseUrl": "…", "apiKey": "…", "model": "…", "extra": {} }
  },
  "ai": { "coverImage": "c-p91xz0", "summaryText": "c-t02kd9" }
}
```

- Lựa chọn nằm ở khóa cấp cao **`ai`**, không nằm trong `providers` (H10). Đọc/ghi qua `user-config.ts` (ghi gộp như mọi khóa khác), các hàm `readAiChoice(env)`, `setAiChoice(slot, id, env)` và `pickAiProvider(slot, env)` (quy tắc chọn ở mục 2.3, dùng chung cho `core/ai` và `api.providers()`) đặt ở `src/core/providers/config.ts` *(quyết định của Claude: cùng chỗ với mọi thứ đọc `providers`, để `removeProvider` xóa được lựa chọn trong cùng một lần ghi)*.
- Xóa provider đang là `coverImage` / `summaryText`: cùng lần ghi xóa luôn lựa chọn. Hộp xác nhận xóa ghi thêm "Provider này đang dùng để tạo ảnh bìa." / "… để tóm tắt truyện."

## 3. Chọn provider cho ảnh bìa và cho tóm tắt (đã quyết: S1)

Người dùng chọn **đánh dấu trong Cài đặt**, giống cách "Đặt làm mặc định" của giọng. Các phương án bị loại: chọn ngay trong hộp Tạo ảnh bìa (S2), luôn dùng provider đầu tiên (S3).

```
Provider tạo ảnh                                    [+ Thêm provider ảnh]
┌───────────────────────────────────────────────────────────────┐
│ Gemini ảnh   Đã cấu hình  ★ Dùng cho ảnh bìa      [Sửa] [Xóa]  │
│ Flux local   Đã cấu hình  [Dùng cho ảnh bìa]      [Sửa] [Xóa]  │
└───────────────────────────────────────────────────────────────┘
Provider văn bản (tóm tắt)                          [+ Thêm provider văn bản]
┌───────────────────────────────────────────────────────────────┐
│ Gateway chat Đã cấu hình  ★ Dùng để tóm tắt       [Sửa] [Xóa]  │
└───────────────────────────────────────────────────────────────┘
```

- Mỗi nhóm hiện một nhãn "★ Dùng cho ảnh bìa" / "★ Dùng để tóm tắt" ở provider **đang được dùng** theo quy tắc mục 2.3. Khi nhóm chỉ có một provider thì nhãn tự nằm ở provider đó, không cần bấm.
- Các provider còn lại có nút cùng tên. Bấm thì ghi `ai.coverImage` / `ai.summaryText` (một lần ghi gộp), không cần kiểm tra kết nối: chọn provider không tốn tiền, và lỗi sẽ hiện khi tạo ảnh.
- Nhóm có từ hai provider mà chưa chọn: không provider nào có nhãn, nhóm hiện dòng "Chưa chọn provider dùng cho ảnh bìa." (văn bản: "… dùng để tóm tắt.").
- `api.providers()` (PC mục 7) trả thêm `usedFor: "coverImage" | "summaryText" | null` cho mỗi mục, tính theo cùng hàm chọn ở `core/ai`, để màn hình không tự suy luật. Thêm lời gọi `setAiChoice(slot: "coverImage" | "summaryText", id: string)`.
- Hộp Tạo ảnh bìa và nút Tóm tắt **không đổi**: lỗi `AiNotConfigured` đã có lời nhắc vào Cài đặt (AB).

## 4. Provider văn bản (đã quyết: T1)

Người dùng chọn thêm **loại provider custom thứ ba, `kind: "text"`, theo chuẩn OpenAI**. Các phương án bị loại: dùng chung gateway của provider ảnh (T2), chưa làm tóm tắt (T3). Chưa biết model và endpoint cụ thể của gateway, nên mọi thứ là trường cấu hình như hai loại kia.

**Cấu hình** (trong `providers`, như hai loại kia): `kind: "text"`, `label`, `baseUrl`, `apiKey` (để trống được), `model`, `extra` (object). Khóa cấm trong `extra`: `model`, `messages`, `stream` (`InputError` khi lưu, kèm tên khóa).

**Hợp đồng** (`src/core/providers/`, cùng chỗ với `ImageGenerator`):

```ts
export interface TextGenerator {
  readonly id: string;
  /** Một lần POST /chat/completions. Không tự thử lại. */
  complete(prompt: string, signal?: AbortSignal): Promise<string>;
  testConnection(signal?: AbortSignal): Promise<{ note: string | null }>;
}
export function getTextGenerator(id: string, env?: Env): TextGenerator; // id không có / sai kind: UnknownProviderError
```

**`complete`** (module `src/core/providers/openai-compatible-text.ts`, `fetch` qua `http.ts`):
- `POST {baseUrl}/chat/completions`, `Authorization: Bearer {apiKey}` chỉ khi key không rỗng.
- Body = `{ ...extra, model, messages: [{ role: "user", content: prompt }], stream: false }`. Chỉ một message `user`, không có `system`, đúng ý AB ("một chuỗi prompt").
- Đọc `choices[0].message.content`. `content` là mảng phần (một số gateway) thì nối các phần `type: "text"`. Thiếu hoặc rỗng: `PermanentProviderError` "Gateway không trả về văn bản."
- *(quyết định của Claude)* Bỏ các khối `<think>…</think>` ở đầu `content` trước khi trả: một số model suy luận trả chúng trong `content`, và chúng không phải mô tả truyện.
- Timeout 120 s (mặc định `http.ts`). Lỗi theo `http.ts`, gồm `retrySafe` của AB; việc thử lại do `withSafeRetry` của AB làm, không làm trong provider.

**`testConnection`**: giống provider ảnh: `GET {baseUrl}/models`; 2xx thành công; 401/403 lỗi key; 404/405 vẫn coi là kết nối được, kèm ghi chú "Gateway không có /models nên chưa kiểm tra được key và model. Hãy bấm Hỏi thử."

**Màn Cài đặt**: nhóm thứ ba "Provider văn bản (tóm tắt)" (mục 3). Hộp provider văn bản có cùng các trường với hộp provider ảnh. Thay cho "Prompt thử / Tạo ảnh thử" là "Câu hỏi thử" (mặc định "Viết một câu giới thiệu ngắn về truyện Tây Du Ký.") và nút **Hỏi thử**, kết quả hiện ngay dưới, không lưu. Hỏi thử thành công cũng tính là kiểm tra thành công để được lưu, giống "Tạo ảnh thử".

**API main / IPC**: `createProvider("text", draft)`, `testProvider(id | null, "text", draft)`, `saveProvider`, `previewRemoveProvider` (luôn không có truyện nào), `removeProvider` nhận kind `"text"`. Thêm `askTestText(id | null, draft, prompt) → { text, ms }`.

**`N2A_PROVIDER=fake`**: `getTextGenerator` trả `FakeTextGenerator` (trả lại một câu cố định), dùng cho e2e "Hỏi thử". Như ảnh, getter `getTextProvider` của `core/ai` vẫn trả `FakeTextProvider` trước khi đọc cấu hình.

## 5. Các quyết định nhỏ khác

- **Kích thước ảnh (H12), đã quyết:** không ép `size`. Hộp provider ảnh có dòng gợi ý dưới ô tham số thêm: "Ảnh bìa là ảnh ngang 16:9: để `size` là `auto` hoặc một kích thước ngang (ví dụ `1536x1024`)."
- `watermark: true` trong `extra` sẽ in watermark lên ảnh bìa: để người dùng tự quyết, không xử lý gì.
- `AiNotConfigured` khi `config.json` hỏng: `readUserConfig` trả `{}` nên thông báo là "chưa cấu hình". Chấp nhận được; màn Cài đặt đã báo file hỏng ở chỗ khác.
- Thời gian chờ: mỗi lần gọi tạo ảnh 120 s (mặc định của `http.ts`, đúng như PC). `count` 4 tuần tự có thể tới 8 phút; hộp thoại luôn có nút huỷ.

## 6. Thứ tự merge

1. **AB vào `main` trước.** AB đã commit migration 5 (`description`) và test hạ cấp ghi cứng số 3/4. AB đụng `core/providers` ít (`retrySafe` trong `base.ts`/`http.ts`).
2. **PC rebase lên `main` mới rồi merge.** Migration của PC thành **số 6**. Mọi test hạ cấp của PC phải `DROP COLUMN description` trước khi đặt `user_version` về số cũ; mọi test hạ cấp của AB (về 3 và 4) phải thêm `DROP COLUMN notice` của `settings`. Không test nào dùng `SCHEMA_VERSION - 1` để chỉ một migration cụ thể (đã sai ngay khi có migration sau).
3. **Nhánh nối** (giai đoạn 2) trên `main` sau bước 2: `GatewayImageProvider`, `resolveImage`/`resolveText`, `webpToPng`, khóa `ai`, nút "Dùng cho ảnh bìa" / "Dùng để tóm tắt" (mục 3), provider văn bản `kind: "text"` (mục 4), test tích hợp, tài liệu.

## 7. Xung đột dự kiến và cách giải

| File | AB | PC | Cách giải |
|---|---|---|---|
| `src/core/library/store.ts` | migration 5 | migration mới | Giữ AB là 5, PC là 6 (mục 6). |
| `library.test.ts`, `open.test.ts` | test hạ cấp về 3/4, drop `description` | test migration dữ liệu cũ | Mỗi test hạ cấp drop cột của **mọi** migration sau nó. |
| `src/core/providers/base.ts` | `TransientProviderError(message, { retrySafe })` | bỏ `DISPLAY_ORDER`, `ProviderField`; thêm `ImageGenerator` | Hai vùng khác nhau trong file; giữ cả hai. |
| `src/core/providers/http.ts` | đặt `retrySafe` (429, `ECONNREFUSED`…) | (giữ nguyên) | Lấy bản AB. |
| `src/core/providers/index.ts`, `config.ts` | — | viết lại | Lấy bản PC; nối thêm `readAiChoice`/`writeAiChoice`. |
| `src/core/library/library.ts` | `description`, `summarizeStory`, `generateCovers`… | `notice`, `previewRemoveProvider` | Vùng khác nhau; ghép tay `LibraryOptions` và `storyInfo`. |
| `src/main/api.ts`, `src/shared/ipc.ts`, `src/renderer/src/api.ts` | 5 lời gọi AI | `providers()` mới, `createProvider`, `testProvider(id, kind, draft)`, `generateTestImage` | Cả hai thêm vào cuối nhóm; giữ cả hai. `READS` của `controller.ts` gồm tên của cả hai bên. |
| `src/main/controller.ts`, `src/main/index.ts` | `cleanCoverTmp`, `libraryOptions` thêm 2 provider | `createProvider(id, draft)` | Ghép tay. |
| `src/cli/library-cli.ts` + test | `story summarize`, `story cover`, `--description` | `voices` theo id, in `notice` ra stderr | Ghép tay; usage xếp lại theo thứ tự lệnh. |
| `src/renderer/src/StoryDialog.tsx` | ô Mô tả, nút Tóm tắt, Tạo bằng AI | danh sách giọng theo provider custom | Ghép tay. |
| `SettingsScreen.tsx`, `ProviderDialog.tsx` | — | viết lại | Lấy bản PC; nhánh nối thêm nút "Dùng cho ảnh bìa" / "Dùng để tóm tắt", nhóm "Provider văn bản", hộp provider văn bản với "Hỏi thử" (dùng lại form provider ảnh). |
| `styles.css` | lưới ảnh bìa | form provider | Ghép cả hai. |
| `scripts/e2e/app.mjs` | bước tạo ảnh bìa | bước provider custom | Giữ cả hai bước, bước PC chạy trước. |
| `docs/cli-json.md`, `AGENTS.md`, `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md`, roadmap | thêm mục ảnh bìa | viết lại mục Providers | Ghép tay; dòng Providers của `AGENTS.md` lấy bản PC rồi thêm một câu về `ai.coverImage`. |

## 8. Kiểm thử tích hợp (nhánh nối)

**Unit, `core/ai`**
- `GatewayImageProvider` với `ImageGenerator` giả: `count` 3 → gọi đúng 3 lần, tuần tự; lần 2 lỗi → trả 1 ảnh, không gọi lần 3; lần 1 lỗi → ném; huỷ sau lần 1 → không gọi lần 2.
- `Library.generateCovers` với provider giả trả WebP thật (tạo bằng ffmpeg trong test) → file `.png`; WebP hỏng → bị bỏ như ảnh hỏng.
- `resolveImage`: `ai.coverImage` hợp lệ; id cũ + một provider ảnh → dùng provider còn lại; id cũ + hai → `AiNotConfigured` (thông báo "nhiều provider"); không có → `AiNotConfigured`; id trỏ tới provider TTS → `AiNotConfigured`; `N2A_PROVIDER=fake` → fake mà không đọc file.
- `resolveText`: các trường hợp như trên với `ai.summaryText` và `kind: "text"`.
- `removeProvider` provider đang là `coverImage` → khóa `ai.coverImage` mất cùng lần ghi; các khóa khác của `config.json` còn nguyên.
- `config.ts`: mục có `kind` lạ được giữ khi ghi, mục không có `kind` bị xóa; id mới không trùng mục bị bỏ qua.
- `OpenAICompatibleText` với `fetch` giả: body có đúng một message `user`, `stream: false`, `extra` gộp trước; không có `Authorization` khi key rỗng; `content` dạng chuỗi và dạng mảng phần; bỏ khối `<think>`; `content` rỗng → `PermanentProviderError`; khóa cấm `messages` → `InputError` khi lưu.
- `api.providers()` trả `usedFor` đúng khi có một, hai provider cùng loại, có và không có `ai.*`; `setAiChoice` với id sai `kind` → `InputError`.
- `ranh giới`: thêm luật vào `src/boundaries/scan.ts`: `core/providers` không import `core/ai`.

**Tích hợp với server HTTP giả kiểu OpenAI** (`src/core/ai/gateway.test.ts`, không phải `.network.test.ts` vì chỉ dùng `127.0.0.1`):
- `node:http` lắng nghe cổng 0, ghi lại mọi request. Các route:
  - `POST /v1/images/generations`: theo header `x-test-mode` hoặc theo prompt, trả `{"data":[{"b64_json":…}]}` (PNG), `{"data":[{"url":"http://127.0.0.1:<port>/img/1.png"}]}`, WebP, `500`, `401`, `400` có thông điệp, hoặc treo (để test huỷ và timeout);
  - `GET /v1/models`: `200` hoặc `404`;
  - `POST /v1/chat/completions`: trả `choices[0].message.content`, `429` rồi `200`.
- `config.json` trong `N2A_CONFIG_DIR` tạm trỏ `baseUrl` về server giả. Gọi **thật** `Library.generateCovers` qua `getImageProvider(env)` (không tiêm provider), ffmpeg thật:
  - `count` 2 → server nhận đúng 2 request, mỗi body có `n: 1`, có `extra`, `model`, `prompt`; có `Authorization` khi có key, không có khi key rỗng; 2 file trong `.cover-tmp/`.
  - `url` → ảnh được tải từ server giả; WebP → file `.png` trong `.cover-tmp/` và `setStory({ thumbnail })` nhận được.
  - `500` → đúng **1** request, `ProcessingError`, `.cover-tmp/` rỗng. `401` → thông báo key.
  - Huỷ khi server treo → request bị đóng phía server, `ProcessingError("Đã huỷ.")`, không còn file tạm.
  - `summarizeStory` → body chỉ có một message `user` chứa tên truyện; `429` một lần → 2 request rồi thành công; `500` → 1 request.
- `controller.test.ts`: `api.generateCovers` với cấu hình trỏ về server giả, `N2A_PROVIDER` không đặt, trả `dataUrl` PNG.
- CLI: `story cover s --count 1 --use 1 --json` với `N2A_CONFIG_DIR` trỏ về server giả.

**E2E app** (`scripts/e2e/app.mjs`, `N2A_PROVIDER=fake`):
- Bước PC: thêm provider ảnh, "Tạo ảnh thử".
- Bước nối: thêm provider ảnh thứ hai, bấm "Dùng cho ảnh bìa" trên provider đó; mở Sửa truyện → Tạo bằng AI → Tạo ảnh → chọn → Lưu → thumbnail đổi, `.cover-tmp` rỗng. Ở chế độ fake, getter `core/ai` không đọc cấu hình, nên đường gọi HTTP thật được phủ bởi test tích hợp ở trên chứ không phải e2e.
- Thêm provider văn bản, Hỏi thử (fake), rồi "Tóm tắt từ các chương" điền ô Mô tả.

**Kiểm tra cuối:** `N2A_OUT_DIR=$(mktemp -d) npm run check`, rồi `npm run build:cli && npm run build:app && xvfb-run -a npm run test:e2e:app`.

## 9. Tài liệu (nhánh nối)

- `AGENTS.md`: một câu trong mục Providers: provider ảnh/văn bản cho tính năng AI được chọn bằng khóa `ai` của `config.json`; `core/ai` gói `core/providers`, không có chiều ngược lại.
- `docs/nghiep-vu.md`: quy tắc chọn provider ảnh (mục 2.3), `n = 1` mỗi lần gọi, WebP được đổi sang PNG, không tự thử lại khi tạo ảnh.
- `docs/thiet-ke-he-thong.md`: sơ đồ `core/ai → core/providers`.
- Ghi chú ở đầu AB và PC trỏ về spec này.

## Để lại cho người xây dựng

- Tên cụ thể của hàm chọn provider và lớp gói.
- Câu chữ của các thông báo chưa ghi ở trên.
- Có tách `webpToPng` thành hàm chung với các thao tác ảnh khác của `ffmpeg.ts` hay không.
