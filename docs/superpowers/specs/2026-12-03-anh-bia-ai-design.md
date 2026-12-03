# Ảnh bìa truyện bằng AI: mô tả truyện, tóm tắt chương, tạo thumbnail

Ngày: 2026-12-03 · Mở rộng phần thumbnail và nền video của [giai đoạn 2](2026-11-30-n2a-phase-2-design.md), mục 3.3.

> Nối với provider custom (provider ảnh/văn bản dùng cho ảnh bìa và tóm tắt, khoá `ai` của `config.json`): xem [spec nối](2026-12-03-noi-anh-bia-provider-custom-design.md).

## Mục đích

Thumbnail của truyện chính là ảnh bìa: nó hiện trong app, được chép sang làm nền video, và người dùng muốn dùng luôn nó làm ảnh bìa khi đăng truyện. Hiện tại người dùng phải tự tìm ảnh, hoặc nhận thumbnail tự tạo (nền trắng, tên truyện chữ đen). Người dùng muốn n2a **tự tạo ảnh bìa bằng AI** từ tên truyện và nội dung truyện. Nội dung lấy từ **mô tả truyện**, do người dùng tự viết hoặc do AI tóm tắt từ các chương đã có.

## Mục tiêu / Không làm / Phản mục tiêu

**Mục tiêu**
- Truyện có trường mới **mô tả**: sửa được trong app (hộp thoại Sửa truyện) và trong CLI.
- Nút **Tóm tắt từ các chương**: AI viết mô tả từ phần đầu truyện. Kết quả chỉ điền vào ô mô tả để người dùng đọc và sửa, chưa lưu.
- Nút **Tạo bằng AI** cạnh thumbnail: mở hộp thoại tạo ảnh bìa, tạo vài ảnh từ tên truyện, mô tả và phong cách, người dùng chọn một ảnh làm thumbnail.
- **AI tự viết tên truyện lên ảnh** *(người dùng chọn)*: yêu cầu gửi đi ghi đúng tên truyện, có dấu, và nhấn mạnh phải viết chính xác. Ảnh sai chữ thì người dùng bấm Tạo lại.
- CLI có lệnh tương ứng cho cả tóm tắt lẫn tạo ảnh.

**Không làm (đợt này)**
- Ảnh GIF hoặc ảnh động.
- **Giao diện Cài đặt để chọn và cấu hình provider ảnh hoặc provider văn bản**, và việc viết các provider thật (OpenAI, Google, Claude…). Người dùng muốn tập trung vào tính năng tạo ảnh bìa và giả định provider đã được cấu hình sẵn. Spec này chỉ định nghĩa hợp đồng mà tính năng cần từ provider (mục "Provider" bên dưới) cùng provider giả để test; phần cấu hình là một spec riêng.
- Tóm tắt dồn dần theo từng chương, lưu tóm tắt chương (phương án B, xem mục Cách làm).
- Chạy tóm tắt hoặc tạo ảnh qua hàng đợi job.
- Tự tạo ảnh khi thêm truyện hoặc thêm chương.
- n2a tự chèn chữ lên ảnh AI.
- Lưu lịch sử các ảnh đã tạo.

**Phản mục tiêu.** Những điều sau mà xảy ra thì coi như thất bại, dù tính năng chạy được:
- Video đã có bị đánh dấu lệch mà người dùng không chủ động đổi nền.
- Ảnh hoặc mô tả bị lưu khi người dùng chưa xác nhận.
- Gọi AI (tốn tiền) mà người dùng không bấm nút.
- Key của provider nằm trong thư mục thư viện hoặc trong `library.db`.
- Không cấu hình provider ảnh hoặc văn bản thì app, CLI hay việc tạo video bị ảnh hưởng (ngoài việc hai nút mới báo chưa cấu hình).

## Ràng buộc

- Mọi quy tắc nghiệp vụ nằm trong `src/core/library`; `src/main/api.ts` và `src/cli/library-cli.ts` chỉ là lớp mỏng. Code provider nằm dưới `src/core/` và **không import `core/library`**, giống `core/providers`.
- Provider gọi REST bằng `fetch`, không thêm SDK (quy tắc hiện có của dự án; dùng lại cách phân loại lỗi tạm thời/vĩnh viễn trong `src/core/providers/http.ts`).
- Key chỉ nằm trong `config.json` của người dùng, đọc và ghi qua `src/core/user-config.ts`.
- Đổi schema bằng một mục mới cuối mảng `MIGRATIONS` trong `src/core/library/store.ts`, không sửa mục cũ.
- Văn bản hiển thị cho người dùng bằng tiếng Việt. UI theo spec giao diện phong cách A (dark, token trong `styles.css`, icon `lucide-react`, không emoji trong `*.tsx`).
- Ảnh từ provider phải qua đúng đường nhập ảnh hiện có (`importImage`: kiểm tra theo nội dung, chỉ JPG/PNG/GIF), để thumbnail AI không khác gì thumbnail người dùng chọn tay.

## Cách làm (các phương án đã cân nhắc)

Phần tạo ảnh chỉ có một cách hợp lý: gọi thẳng provider khi người dùng bấm nút rồi trả ảnh về để chọn. Chỗ phải chọn là **cách tóm tắt chương**, vì truyện có thể dài hàng trăm chương.

| Phương án | Cách làm | Đánh đổi |
|---|---|---|
| **A. Phần đầu truyện, một lần gọi** *(người dùng chọn)* | Lấy văn bản từ chương 1 trở đi đến giới hạn độ dài, một yêu cầu viết mô tả | Đơn giản, rẻ, không thêm bảng. Mô tả phản ánh phần mở đầu chứ không phải diễn biến về sau, nhưng với ảnh bìa thì vậy là đủ, và người dùng sửa được mô tả. |
| B. Tóm tắt dồn dần | Lưu tóm tắt từng chương theo hash văn bản, rồi gộp | Phủ cả truyện, nhưng thêm bảng và migration. Lần đầu với truyện dài phải gọi hàng trăm lần (tốn tiền, dễ chạm hạn mức), cần xử lý dở chừng. |
| C. Như B, chạy qua job | Thêm loại job, worker tóm tắt ở chế độ nền | Phải sửa worker, màn Jobs, hợp đồng JSON. Tốn công nhất cho một nút. |

Người dùng chọn A. Khi cần mô tả thể hiện cả truyện thì có thể nâng lên B sau.

## Thiết kế

### Dữ liệu

- Migration mới: `ALTER TABLE stories ADD COLUMN description TEXT;` (null = chưa có mô tả).
- `showStory` / `listStories` trả thêm `description`. Thêm trường vào JSON của `story show` / `story list` và ghi vào `docs/cli-json.md` (đây là hợp đồng với crawler: chỉ thêm trường, không đổi trường cũ).
- `setStory` / `addStory` nhận `description` (chuỗi rỗng sau khi trim = xoá về null). Đổi mô tả **không** làm video lệch.

### Provider

Hai loại provider mới, tách khỏi TTS, nằm trong `src/core/ai/` *(quyết định của Claude)*:

```ts
interface TextProvider {
  /** Một lượt hỏi một lượt trả lời; trả về văn bản thuần. */
  complete(prompt: string, opts?: { signal?: AbortSignal }): Promise<string>;
}
interface ImageProvider {
  /** Tạo `count` ảnh 16:9 từ `prompt`; trả về bytes ảnh (PNG/JPEG). Có thể trả ít hơn `count`. */
  generate(prompt: string, opts: { count: number; signal?: AbortSignal }): Promise<Uint8Array[]>;
}
function getTextProvider(env?): TextProvider;   // ném AiNotConfigured khi chưa cấu hình
function getImageProvider(env?): ImageProvider; // ném AiNotConfigured khi chưa cấu hình
```

- `getTextProvider` / `getImageProvider` đọc lựa chọn từ `config.json` (cách lưu do spec cấu hình quyết định). Ở spec này, khi chưa có provider nào thì chúng ném `AiNotConfigured`, với thông báo tiếng Việt "Chưa cấu hình provider tạo ảnh/văn bản trong Cài đặt."
- `TextProvider.complete` chỉ nhận **một chuỗi prompt**, không có system prompt, temperature hay giới hạn token. Như vậy nó hợp với cả Claude API lẫn ChatGPT đăng nhập (ChatGPT đăng nhập từ chối system prompt và các tham số này).
- Provider giả `fake` cho cả hai loại: văn bản trả về một mô tả cố định có chứa tên truyện; ảnh trả về PNG 1280×720 đơn sắc (có thể dùng lại `renderThumbnail`). `N2A_PROVIDER=fake` (đã dùng cho TTS) cũng bật provider giả cho hai loại mới, để test app và e2e chạy không cần key.

### Tóm tắt từ các chương (core)

`Library.summarizeStory(slug, { signal? }): Promise<{ description: string; chaptersUsed: number; truncated: boolean }>`

- Đọc chương theo `position` tăng dần, từ file `text/<id>.txt`, làm sạch bằng `cleanText`. Ghép lại kèm tiêu đề chương cho đến khi đủ **40.000 ký tự** (đếm code point) *(quyết định của Claude, khoảng 10 nghìn token)*. Chương cuối bị cắt ở ranh giới đoạn.
- Truyện chưa có chương nào thì báo `InputError` "Truyện chưa có chương nào để tóm tắt."
- Prompt (tiếng Việt) yêu cầu: viết mô tả 3–5 câu về bối cảnh, nhân vật chính và mâu thuẫn chính, giọng văn giới thiệu truyện, không tiết lộ kết, chỉ trả về đoạn mô tả. Prompt có tên truyện.
- Kết quả được trim. **Không lưu vào DB**: app điền vào ô, CLI in ra. Lưu là việc của `setStory`.

### Tạo ảnh bìa (core)

`Library.coverPrompt({ name, description?, style? }): string`: dựng prompt mặc định để UI hiển thị và cho người dùng sửa. Nhận thẳng tên và mô tả, **không cần slug**, để dùng được cả ở hộp Thêm truyện (truyện chưa tồn tại) *(quyết định của Claude)*. App và CLI truyền giá trị đang gõ hoặc đã lưu.
- Gồm: ảnh bìa truyện ngang 16:9; tên truyện **nguyên văn trong ngoặc kép**, kèm yêu cầu viết đúng từng chữ và dấu tiếng Việt, chữ lớn, dễ đọc; mô tả (tham số `description` nếu được truyền, không thì lấy mô tả đã lưu); phong cách nếu có.
- Không có mô tả thì vẫn dựng được prompt chỉ từ tên truyện.

`Library.generateCovers({ prompt, count, signal? }): Promise<{ files: string[] }>` (không cần slug, cùng lý do)
- Gọi `getImageProvider().generate(prompt, { count })`. `count` từ 1 đến 4, mặc định **2** *(quyết định của Claude)*.
- Mỗi ảnh được ghi vào thư mục tạm **của thư viện**, `<thư viện>/.cover-tmp/<random>.<ext>` *(quyết định của Claude: truyện mới chưa có thư mục, và không được ghi gì vào thư mục truyện trước khi người dùng xác nhận)*, và kiểm tra bằng cùng hàm nhận diện ảnh mà `importImage` dùng. Ảnh không đọc được thì bỏ. Không còn ảnh nào thì báo `ProcessingError`.
- Trả về đường dẫn tuyệt đối để app hiển thị và để `setStory({ thumbnail })` nhập vào sau.
- Dọn `.cover-tmp/` khi: chọn xong ảnh (sau `setStory`), huỷ hộp thoại, và lúc mở thư viện (xoá file cũ hơn 1 ngày) *(quyết định của Claude)*.

**Chọn ảnh** đi qua đúng `setStory(slug, { thumbnail: <đường dẫn tạm> })`, nên giữ nguyên mọi quy tắc đang có:
- Thumbnail đổi, `thumbnail_auto = 0`.
- Truyện chưa có video và nền đang chép từ thumbnail thì nền đổi theo. Truyện đã có video thì nền giữ nguyên, **video không lệch**. Người dùng muốn dùng ảnh mới làm nền thì bấm "dùng thumbnail làm nền" như hiện nay (lúc đó app đã cảnh báo video lệch).

Ảnh lưu ở kích thước provider trả về. Ảnh không đúng 1280×720 thì vẫn được dùng: video đã tự scale và căn giữa ảnh nền.

### App

- **Hộp thoại Sửa truyện / Thêm truyện** (`StoryDialog.tsx`):
  - Ô **Mô tả** (textarea nhiều dòng) dưới ô Tên.
  - Nút **Tóm tắt từ các chương**, chỉ có khi sửa truyện đã có chương. Bấm thì nút chuyển sang trạng thái đang chạy và có thể huỷ. Xong thì điền kết quả vào ô. Ô đang có chữ thì hỏi trước khi ghi đè.
  - Cạnh chọn thumbnail: nút **Tạo bằng AI**. Ở hộp Thêm truyện nút cũng dùng được (dựa trên tên và mô tả đang gõ). Ảnh chọn được sẽ thành giá trị `thumb` của hộp thoại, lưu khi bấm Lưu như ảnh chọn tay.
- **Hộp thoại Tạo ảnh bìa** (mới):

```
┌ Tạo ảnh bìa ──────────────────────────────────────┐
│ Phong cách [tranh thuỷ mặc, tông xanh         ]   │
│ ▸ Yêu cầu gửi cho AI (bấm để xem và sửa)          │
│ Số ảnh [2 ▾]                          [Tạo ảnh]   │
│ ┌────────┐ ┌────────┐                             │
│ │ ảnh 1  │ │ ảnh 2 ✓│                [Tạo lại]    │
│ └────────┘ └────────┘                             │
│                         [Huỷ]  [Dùng ảnh đã chọn] │
└───────────────────────────────────────────────────┘
```

  - Phần "Yêu cầu gửi cho AI" thu gọn mặc định, mở ra là textarea chứa `coverPrompt(...)`. Sửa phong cách thì prompt dựng lại, trừ khi người dùng đã sửa tay prompt (khi đó giữ bản sửa tay và hiện nút "Dựng lại từ phong cách").
  - Đang tạo: hiện trạng thái đang chạy, có nút huỷ. Lỗi thì hiện bằng `errorText` như các lỗi khác. Lỗi chưa cấu hình kèm lời nhắc vào Cài đặt.
  - Tạo lại thì thay lượt ảnh trước (xoá file tạm của lượt cũ).
  - CSP của renderer chỉ cho `img-src 'self' data:`, nên lớp API (`generateCovers` trong `api.ts`) trả về cả đường dẫn lẫn `data:` URL của từng ảnh, như `api.thumbnail(slug)` đang làm. Không nới CSP *(quyết định của Claude)*.
- `src/shared/ipc.ts` + `src/main/api.ts` thêm: `summarizeStory`, `coverPrompt`, `generateCovers`, `discardCovers`. Các lời gọi dài nhận huỷ: cơ chế huỷ qua IPC để builder chọn.
- Đọc chương để tóm tắt và gọi provider chạy trong main process (không qua worker) *(quyết định của Claude)*: đây là lời gọi người dùng chờ, không phải việc hàng đợi.

### CLI

```
n2a story add ... [--description TEXT]
n2a story set <slug> [--description TEXT]           # "" để xoá
n2a story summarize <slug> [--save]                 # in mô tả; --save thì lưu luôn
n2a story cover <slug> [--style TEXT] [--prompt TEXT] [--count N] [--out DIR] [--use N]
```

- `story cover` tạo ảnh và chép vào `--out` (mặc định thư mục hiện hành), tên `cover-<slug>-<i>.<ext>`. `--use N` đặt luôn ảnh thứ N làm thumbnail (qua `setStory`). Không có `--use` thì in đường dẫn ảnh, để người dùng tự chọn bằng `story set --thumbnail`.
- Tất cả nhận `--json`. Ghi định dạng vào `docs/cli-json.md`.

### Lỗi

- Chưa cấu hình provider: `AiNotConfigured` (lỗi đầu vào, mã thoát giống `InputError`).
- Lỗi mạng hoặc dịch vụ: dùng phân loại của `http.ts`. **Tạo ảnh không tự thử lại** *(quyết định của Claude)*: timeout hoặc 5xx có thể đã bị tính tiền dù câu trả lời bị mất, và tự gửi lại là gọi AI tốn tiền khi người dùng không bấm nút. Lỗi được hiện ra, người dùng bấm Tạo lại. **Tóm tắt** chỉ tự thử lại khi chắc chắn chưa tốn tiền (429, hoặc kết nối bị từ chối trước khi gửi được yêu cầu), tối đa 2 lần, huỷ được trong lúc chờ. Lỗi vĩnh viễn (key sai, nội dung bị từ chối, hết hạn mức) hiện nguyên thông báo của dịch vụ, đã dịch phần đầu sang tiếng Việt.
- Không lỗi nào ở đây được làm thay đổi DB: chỉ `setStory` ghi.

## Kiểm thử

- `store`: migration thêm `description`, thư viện cũ mở lên vẫn đúng.
- `library`: set/show mô tả; chuỗi rỗng thành null; đổi mô tả không làm lệch video.
- `summarizeStory` với provider giả: thứ tự chương, giới hạn 40.000 ký tự và cờ `truncated`, truyện không chương báo lỗi, prompt chứa tên truyện.
- `coverPrompt`: có tên nguyên văn, có hoặc không có mô tả và phong cách.
- Lỗi: tạo ảnh gặp 5xx thì gọi provider đúng một lần; tóm tắt gặp 429 thì thử lại tối đa 2 lần.
- `generateCovers` với provider giả: ghi file tạm, loại ảnh hỏng, chọn ảnh qua `setStory` giữ đúng quy tắc nền (truyện có video thì nền không đổi, không lệch).
- `controller.test.ts`: bốn lời gọi API mới với provider giả.
- CLI: `story summarize --save`, `story cover --use 1 --json`.
- E2E app (`scripts/e2e/app.mjs`): mở Sửa truyện → Tạo bằng AI → chọn ảnh → Lưu → thumbnail đổi.
- `boundaries/repo.test.ts`: `core/ai` không import `core/library`, `electron` hay thư mục khác.

## Để builder quyết định

- Tên file và module cụ thể trong `src/core/ai/`, tên lớp lỗi.
- Câu chữ chính xác của hai prompt (giữ các yêu cầu đã nêu).
- Cơ chế huỷ qua IPC.
- Bố cục chi tiết và trạng thái chờ của hộp thoại Tạo ảnh bìa trong phạm vi phong cách A.
