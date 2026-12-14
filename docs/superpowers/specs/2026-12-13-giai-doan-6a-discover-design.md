# n2a — Giai đoạn 6a: Discover và nguồn webnovel.vn (đưa truyện vào thư viện)

Ngày: 2026-12-13
Liên quan: [Roadmap](../../ROADMAP.md) (giai đoạn 6a) · [Định hướng mới](2026-12-13-dinh-huong-moi-design.md) (mục 3, 5.4) · [Giai đoạn 5](2026-12-13-giai-doan-5-audio-theo-chuong-design.md)

Ký hiệu: phần không ghi chú là **quyết định của người dùng** (ở đây hoặc trong tài liệu định hướng); *(quyết định của Claude)* là lựa chọn của người viết spec, người xây dựng có thể đổi nếu có lý do và ghi lại.

## 1. Mục đích

Người dùng tìm truyện nổi bật trên webnovel.vn ngay trong app, lưu vào thư viện, rồi tạo audio các chương miễn phí để nghe ở nền. Thay cho việc tự chép từng chương ra file `.txt`.

**Khảo sát 2026-12-13** (user-agent `n2a/0.0.0`, nghỉ 2 giây giữa các lượt): webnovel.vn chỉ cho đọc miễn phí khoảng **20 chương đầu** mỗi truyện (Huyền Giám Tiên Tộc: 1–20 mở, từ 21 khoá trên 3.635 chương; hai truyện khác: 20 mở, 21 khoá; Sơn Hải Đề Đăng: 21 mở, 50 khoá). Người dùng chốt: **20 chương là đủ**, giữ nguyên thiết kế. Đọc chương đã mua/hội viên vẫn ở "Sau này".

Giai đoạn 6 được chia: **6a** (tài liệu này) đưa truyện vào thư viện; **6b** giữ truyện khớp với nguồn (kiểm tra chương mới, tự tạo audio chương mới, đồng bộ, cờ "sửa tay", "không còn ở nguồn", nguồn đổi thứ tự).

## 2. Mục tiêu, không làm, phản mục tiêu

**Mục tiêu**
- Tab **Discover**: các hàng đề xuất của mọi nguồn đang bật; tìm kiếm trên mọi nguồn đang bật, kết quả về đến đâu hiện đến đó; chi tiết truyện; nút **Lưu vào thư viện** (truyện đã lưu hiện "Đã lưu" + nút mở).
- Lưu truyện: tạo truyện (tên, mô tả, ảnh bìa nguồn làm thumbnail, nguồn + địa chỉ), chuyển sang màn hình truyện, **ở nền** tải mục lục và văn bản các chương miễn phí xen kẽ nhau (mục 4.4). Không tự tạo audio.
- Hàng chờ tải chương tách khỏi hàng chờ TTS, chạy song song, lịch sự với nguồn, làm tiếp được sau khi thoát app.
- Trạng thái chương mới: **chưa tải**, **đang tải**, **bị khoá**, **lỗi tải** (có nút thử lại).
- Bật/tắt nguồn trong Cài đặt.
- **Schema 10**: migration thật từ 9. Thư viện của giai đoạn 5 mở được và giữ nguyên dữ liệu.
- Job audio theo khoảng và các cách tạo job khác **bỏ qua chương chưa có nội dung** và báo rõ; chạy nhanh với truyện hàng nghìn chương.

**Không làm** (6b hoặc sau)
- Kiểm tra chương mới (tay hay tự động), nhãn "+N chương mới", "tự tạo audio chương mới", đồng bộ nội dung, cờ "sửa tay", trạng thái "không còn ở nguồn", nguồn đổi thứ tự: **6b**.
- Đăng nhập, chương đã mua/hội viên, tiêu xu. Nguồn thứ hai. Tạm dừng tải theo từng truyện.
- Đổi pipeline TTS, cách giữ cache giọng đọc.

**Phản mục tiêu** (chạy được vẫn tính là thất bại)
- Trang khoá, trang lỗi, trang chặn hay trang đăng nhập được lưu như văn bản chương.
- Lưu một truyện sinh job audio (kể cả khi `autoJob` bật).
- Tải dồn dập: nhiều lượt cùng lúc vào một nguồn, không nghỉ giữa các lượt, hay tải hàng nghìn trang chương đã biết là khoá.
- Thoát app giữa lúc tải thì lần sau tải lại từ đầu những chương đã có.
- Nguồn đổi giao diện mà app vẫn "tải xong" với văn bản rỗng hay rác (phải hỏng ồn ào).
- Thư viện giai đoạn 5 bị từ chối hay mất dữ liệu khi mở bằng bản 6a.
- Giao diện treo khi đang tải.

## 3. Phương án đã chọn

Việc gọi nguồn (đề xuất, tìm kiếm, chi tiết) và hàng chờ tải chạy **trong main**, trong `Controller` (người dùng chọn, 2026-12-13).

| Hướng | Đánh giá |
|---|---|
| **A. Trong main** ✅ | Ít code nhất: không thêm tiến trình, khoá hay giao thức tin nhắn. Nút thắt là nhịp tải lịch sự (khoảng 1 lượt/giây), không phải CPU: mỗi chương vài ms phân tích HTML và một giao dịch DB ngắn. Dừng bằng `AbortSignal` khi thoát. |
| B. Thêm một `utilityProcess` chỉ để tải | Tách biệt hơn, nhưng thêm vòng đời tiến trình, xử lý chết, giao thức, e2e cho một việc nhẹ; tìm kiếm/đề xuất vẫn phải ở main nên việc gọi nguồn bị chia đôi. |
| C. Ghép vào tiến trình TTS | Trái yêu cầu hai hàng chờ chạy song song. Loại. |

Để giữ đường lui sang B: vòng tải là một hàm lõi `runDownloads(lib, sources, { signal, onEvent })` (giống `runQueue`), không import Electron. *(quyết định của Claude)*

## 4. Thiết kế

### 4.1 Schema 10 *(tên cột: quyết định của Claude)*

Đây là migration thật đầu tiên sau `BASE_VERSION = 9`: thêm phần tử thứ hai vào `MIGRATIONS` (không sửa phần tử đầu).

```sql
ALTER TABLE stories ADD COLUMN source TEXT;            -- id nguồn ('webnovel-vn'), NULL = truyện thường
ALTER TABLE stories ADD COLUMN toc_done INTEGER NOT NULL DEFAULT 0;  -- 1 = đã tải xong mục lục lần đầu
ALTER TABLE stories ADD COLUMN fetch_error TEXT;       -- lỗi cấp truyện (nguồn từ chối, giao diện đổi), NULL = không lỗi
CREATE UNIQUE INDEX stories_source ON stories(source, source_url) WHERE source IS NOT NULL;
ALTER TABLE chapters ADD COLUMN fetch_state TEXT;      -- NULL = có văn bản; 'chua-tai' | 'bi-khoa' | 'loi-tai'
ALTER TABLE chapters ADD COLUMN fetch_error TEXT;      -- lý do lỗi tải, hiện cho người dùng
ALTER TABLE chapters ADD COLUMN fetched_at INTEGER;    -- lần tải/kiểm cuối; NULL với 'bi-khoa' nghĩa là suy ra, chưa mở trang (mục 4.4)
```

- **Bất biến:** `fetch_state IS NULL` ⇔ chương có văn bản (`text/<id>.txt` tồn tại, `text_hash` là hash của nó). Chương chưa có văn bản có `text_hash = ''` và không có file. Không dựng lại bảng `chapters` chỉ để bỏ `NOT NULL` *(quyết định của Claude: migration ngắn, ít rủi ro; người xây dựng được dựng lại bảng nếu thấy `''` gây rắc rối và ghi lý do)*.
- "Đang tải" **không lưu DB**: là trạng thái trong bộ nhớ của `runDownloads` (chương đang tải), gửi qua sự kiện. Trong DB chương đó vẫn là `chua-tai`, nên thoát app giữa chừng thì lần sau tải lại đúng chương đó.
- Migration **không điền** `source` cho truyện có sẵn, kể cả khi `source_url` là địa chỉ webnovel.vn: người dùng chưa có thư viện thật (spec giai đoạn 5), và gắn nguồn cho truyện có chương thêm tay sẽ làm mục lục chèn trùng mọi chương. Discover chỉ nhận ra truyện đã lưu qua Discover; truyện tạo tay trùng tên thì Discover tạo truyện mới (slug có hậu tố như hiện nay). *(quyết định của Claude)*
- Thư viện tạo mới chạy cả hai bước (9 rồi 10). Thư viện giai đoạn 5 (`user_version = 9`) được nâng lên 10 khi mở. `LibraryTooOld` giữ nguyên cho 1..8. `LibraryTooNew` cho > 10 giữ nguyên.

### 4.2 `src/core/sources/`

Lõi TypeScript thuần: không import Electron, không import `core/library` (thêm luật vào `src/boundaries/`). `core/library` chỉ import **kiểu** và hàm thuần của `core/sources`.

**Giao diện nguồn** *(tên: quyết định của Claude)*:

```ts
type StoryCard = { url: string; name: string; cover?: string; author?: string; chapters?: number };
type StoryInfo = StoryCard & { description?: string; genres: string[]; chapters: number };
type TocEntry  = { url: string; title: string; index: number };      // index = số thứ tự ở nguồn
type ChapterResult = { kind: "ok"; text: string; title?: string } | { kind: "locked" };

interface Source {
  id: string; name: string; home: string;                             // 'webnovel-vn', 'webnovel.vn', 'https://webnovel.vn/'
  owns(url: string): boolean;                                         // địa chỉ này thuộc nguồn này
  suggestions(ctx): Promise<{ title: string; items: StoryCard[] }[]>;
  search(query: string, ctx): Promise<StoryCard[]>;
  story(url: string, ctx): Promise<StoryInfo>;
  toc(url: string, ctx, onPage: (entries: TocEntry[], page: number, pages: number) => Promise<void>): Promise<void>;
  chapter(url: string, ctx): Promise<ChapterResult>;
}
```

`ctx` mang `signal` và client HTTP lịch sự của nguồn. Danh sách nguồn có sẵn trong code (`builtinSources`), bản đầu chỉ `webnovel-vn`.

**Lỗi** (để UI báo đúng câu):
- `SourceRefused`: 401/403, trang chặn/đăng nhập nhận ra được, hay `robots.txt` cấm đường dẫn. Báo "webnovel.vn từ chối n2a (…)". **Không lách, không thử lại tự động.**
- `SourceLayoutChanged`: không tìm thấy phần tử bắt buộc (khối nội dung, danh sách kết quả, mục lục…). Báo "Không đọc được trang của webnovel.vn, có thể trang đã đổi giao diện; cần cập nhật n2a." **Không thử lại tự động.**
- `SourceTransient`: lỗi mạng, timeout, 429, 5xx. Thử lại có lùi.
- `SourceNotFound`: 404 cho một trang cụ thể.

Phân loại lỗi mạng dùng lại cách của `core/providers/http.ts` (`NEVER_SENT`, timeout, abort). Có thể tách phần chung ra một module nhỏ dùng cho cả hai *(quyết định của Claude)*.

**Client HTTP lịch sự** (một thể hiện cho mỗi host) *(thông số: quyết định của Claude)*:
- User-agent `n2a/<phiên bản>` (phiên bản lấy như `src/main/version.ts`, truyền vào lõi). Không giả trình duyệt.
- `robots.txt`: tải lần đầu dùng, cache trong bộ nhớ 24 giờ; áp nhóm khớp `n2a` nếu có, không thì nhóm `*`. Tải `robots.txt` lỗi mạng thì coi như tạm thời (thử lại sau); 404 thì coi như không cấm gì.
- **Tối đa 1 lượt cùng lúc mỗi host; cách nhau tối thiểu 1 giây** (tính từ lúc lượt trước xong).
- 429/503: tôn trọng `Retry-After` nếu có, không thì lùi 5 s, 15 s, 45 s, 2 phút (tối đa 4 lần thử lại mỗi yêu cầu), sau đó ném `SourceTransient`. Trong thời gian lùi, mọi yêu cầu tới host đó cùng chờ.
- **Ưu tiên lượt tương tác:** yêu cầu từ Discover (đề xuất, tìm kiếm, chi tiết, ảnh bìa) đi trước lượt tải nền đang chờ, nhưng vẫn theo luật 1 lượt/1 giây.
- Timeout 30 giây mỗi yêu cầu. Chuyển hướng: chỉ theo chuyển hướng trong cùng host; chuyển sang host khác hay sang trang đăng nhập (đường dẫn chứa `dang-nhap`/`login`) → `SourceRefused`.

**Thư viện phân tích HTML: `node-html-parser`** (thêm vào `dependencies`) *(quyết định của Claude)*. Lý do: nhỏ, nhanh, có `querySelector`/`querySelectorAll`, `getAttribute`, `text` đã giải mã thực thể; `<br>` cho `\n` qua `rawText`. Không cần DOM đầy đủ như `linkedom`/`jsdom`, không cần API kiểu jQuery của `cheerio`. Kiểm tra nó vào được bản đóng gói (electron-vite/electron-builder) bằng e2e bản đóng gói.

### 4.3 Nguồn `webnovel-vn`

Theo khảo sát 2026-12-13 (định hướng mục 3 và phần dưới). Mọi bộ chọn là **bắt buộc**: thiếu thì `SourceLayoutChanged`, không trả danh sách rỗng âm thầm (riêng tìm kiếm không có kết quả thì phân biệt bằng trang "không tìm thấy", người xây dựng chọn dấu hiệu từ fixture).

- **Đề xuất:** trang chủ `https://webnovel.vn/`, hai hàng **"Bảng xếp hạng"** và **"Truyện mới ra mắt"** (tìm theo tiêu đề `h2`/`h3` của khối). Bỏ "Sách hội viên" (sách cho hội viên, không phải truyện miễn phí) và các khối blog.
- **Tìm kiếm:** `GET https://webnovel.vn/tim-kiem/?tukhoa=<từ khoá>` (mã hoá URL). Chỉ trang kết quả đầu *(quyết định của Claude)*.
- **Thông tin truyện:** trang `https://webnovel.vn/<slug>/`: tên, tác giả, mô tả, ảnh bìa (`og:image`, ví dụ `https://cdn.webnovel.vn/img/…/<slug>.webp`), thể loại. Số chương: chỉ số (`.chapter-item__index`) của mục cuối trên trang mục lục cuối, hoặc ước theo `data-max × 20` nếu chưa tải trang cuối (hiện "khoảng"). *(Người xây dựng chọn cách rẻ nhất đúng; trang chi tiết được phép tốn thêm 1 lượt.)*
- **Mục lục:** trang 1 là trang truyện; trang `k` là `https://webnovel.vn/<slug>/<k>/`. Số trang lấy từ `button.pagination__go-btn[data-max]` (182 với 3.635 chương; 20 chương mỗi trang). Mỗi mục: `a.chapter-item__link` (href = địa chỉ chương), `.chapter-item__index`, `.chapter-item__title`. **Mục lục không cho biết chương nào khoá** (đã kiểm: không có lớp `chapter-item--locked` hay giá trên trang cuối).
- **Chương:** `https://webnovel.vn/<slug>/chuong-N/`. Nội dung trong `#chapter-c`, đoạn ngăn bởi `<br><br>`. Chương khoá vẫn HTTP 200, `#chapter-c` chứa `.unlock__chapter` (nút `#click-to-show`, `data-xu`) → `{ kind: "locked" }`.
- **Lọc rác:** dòng quảng cáo/"truyện được đăng tại…" nếu có, theo những gì thấy trong fixture; nằm trong module nguồn. Phần dọn chung (NFC, đoạn) giữ ở `core/text` và `normalizeStoredText`.

**Fixture** (`src/core/sources/fixtures/webnovel-vn/`): trang chủ, kết quả tìm kiếm, trang "không tìm thấy", trang truyện (mục lục trang 1), trang mục lục cuối, một chương mở, một chương khoá. **Mọi văn bản truyện (nội dung chương, mô tả) thay bằng văn bản giả**, giữ nguyên cấu trúc thẻ. Bỏ script/style/khối không dùng cho nhỏ. Tạo bằng một script `scripts/capture-fixtures-webnovel.mjs` (tải với client lịch sự rồi thay nội dung), chạy tay, không chạy trên CI.

**Test mạng** (`webnovel-vn.network.test.ts`, chạy bằng `npm run test:network`, không trong `check`): đề xuất có ≥ 1 hàng không rỗng; tìm "huyền giám" có kết quả; Huyền Giám Tiên Tộc chương 1 `ok` với ≥ 1.000 ký tự, chương 3000 `locked`. Đây là cách phát hiện nguồn đổi giao diện trước khi người dùng gặp.

### 4.4 Hàng chờ tải (`runDownloads`)

Nằm trong `core/library` (cần ghi DB), nhận danh sách nguồn qua tham số. `Controller` chạy nó khi mở thư viện và khi có việc mới; dừng bằng `AbortSignal` khi đóng thư viện hay thoát app.

**Việc cần làm được suy ra từ DB, không có bảng hàng chờ riêng** *(quyết định của Claude)*. Một truyện có việc khi `source IS NOT NULL`, `fetch_error IS NULL`, nguồn đang bật, và (`toc_done = 0` hoặc còn chương `chua-tai`). Truyện được làm lần lượt theo thời điểm lưu (cũ trước); mỗi lúc một truyện mỗi nguồn.

**Với một truyện** *(sửa 2026-12-14 theo yêu cầu người dùng: xen kẽ mục lục và văn bản thay vì tải hết mục lục trước; vẫn 1 lượt cùng lúc mỗi host)*: tải một trang mục lục, rồi văn bản các chương `chua-tai` vừa có (bước 2), rồi trang mục lục tiếp theo. Với webnovel.vn, ~20 chương miễn phí nằm ở trang mục lục đầu nên có nội dung sau vài chục giây, không phải chờ 182 trang mục lục.
1. **Mục lục** (nếu `toc_done = 0`): tải từng trang theo thứ tự. Mỗi trang xong thì trong một giao dịch ngắn thêm các chương chưa có (so theo `source_url`, đã có chỉ mục duy nhất) vào cuối, theo thứ tự nguồn, `fetch_state = 'chua-tai'`, `text_hash = ''`. Hết trang thì `toc_done = 1`. Thoát giữa chừng: lần sau tải lại mục lục từ trang 1; mục đã có được bỏ qua nên không trùng. *(Danh sách chương hiện dần trên màn hình truyện.)*
2. **Văn bản**: các chương `chua-tai` theo `position`. Mỗi chương:
   - `ok` và qua **kiểm nội dung** → ghi `text/<id>.txt` (file tạm rồi đổi tên), `text_hash`, `fetch_state = NULL`, `fetched_at`. Tiêu đề lấy từ mục lục. **Không đưa vào job audio nào**, kể cả khi `autoJob` bật (không đi qua nhánh auto job của `addChapter`).
   - `locked` → `fetch_state = 'bi-khoa'`, `fetched_at = now`.
   - Không qua kiểm nội dung, `SourceNotFound`, hay `SourceTransient` sau hết lượt thử lại → `fetch_state = 'loi-tai'`, `fetch_error` = lý do; đi tiếp chương sau.
   - `SourceRefused`/`SourceLayoutChanged` → ghi `stories.fetch_error`, **dừng truyện này** (và mọi việc của nguồn đó trong lượt chạy này); chương đang tải giữ `chua-tai`.
3. **Quy tắc dừng khi gặp chương khoá:** sau **5 chương liên tiếp `bi-khoa`**, mọi chương `chua-tai` còn lại **có vị trí sau** chúng được đánh `bi-khoa` với `fetched_at = NULL` ("suy ra, chưa mở trang") mà không tải. Từ đó chỉ còn tải mục lục: chương do các trang mục lục sau thêm vào cũng được đánh `bi-khoa` suy ra, không mở trang chương nào; làm tiếp sau khi thoát app cũng vậy (chuỗi khoá đếm từ DB). Với Huyền Giám Tiên Tộc: 182 lượt mục lục + khoảng 25 lượt chương, thay vì 3.635. 6b sẽ kiểm lại chương khoá khi kiểm tra chương mới. *(Con số 5: quyết định của Claude.)*

**Kiểm nội dung trước khi nhận** *(ngưỡng: quyết định của Claude)*: sau khi lọc rác và chuẩn hoá, văn bản phải có ≥ 300 ký tự không phải khoảng trắng; không chứa dấu hiệu khung khoá/đăng nhập (`unlock__chapter`, `UnlockChapterClick`, form đăng nhập) ở bất cứ đâu trong `#chapter-c`; HTTP 200 và địa chỉ cuối cùng vẫn là trang chương. Không qua → `loi-tai` với lý do ("nội dung quá ngắn", "trang không có nội dung chương"…).

**Sự kiện** gửi lên renderer (qua cơ chế sự kiện hiện có của `Controller`): truyện đang tải, chương đang tải, đếm (đã tải / khoá / lỗi / tổng), lỗi cấp truyện, xong. Truyện bị xoá giữa lúc tải: `runDownloads` bỏ chương đang tải và chuyển sang việc khác, không ghi gì vào thư mục đã xoá.

**Thử lại:** "Thử lại" trên một chương `loi-tai`, "Thử lại các chương lỗi", và "Tải tiếp" khi truyện có `fetch_error` (xoá `fetch_error`, đưa `loi-tai` về `chua-tai`) rồi đánh thức `runDownloads`. Chương `bi-khoa` không có nút thử lại trong 6a.

### 4.5 Lưu truyện vào thư viện

`saveFromSource(sourceId, url)` (lõi) *(tên: quyết định của Claude)*:
- Truyện đã có (`source`, `source_url` trùng) → trả slug của nó, không tạo mới.
- Tải `story(url)`, tải ảnh bìa (qua client lịch sự). Ảnh `webp` chuyển sang PNG bằng `webpToPng` có sẵn; tải ảnh lỗi thì dùng thumbnail tự vẽ như truyện thường và thêm cảnh báo.
- `addStory` với tên, mô tả, thumbnail, `sourceUrl`, cộng `source`; giọng/tốc độ theo mặc định. `toc_done = 0`.
- Đánh thức `runDownloads`. Trả slug; app chuyển sang màn hình truyện.

### 4.6 Tạo audio khi có chương chưa có văn bản

- `createJob` (theo khoảng, `missing`, danh sách chương, cả truyện) **bỏ qua chương có `fetch_state` khác NULL**, trả thêm `noText: number` và UI báo "bỏ qua N chương chưa có nội dung". Nếu không còn chương nào thì báo lỗi rõ ("Các chương … chưa có nội dung").
- Khoảng chương vẫn tính theo `position` (gồm cả chương chưa có văn bản), để số thứ tự khớp với nguồn.
- Worker gặp chương không có văn bản (tranh chấp hiếm) → mục đó lỗi với câu rõ ràng, không crash.
- **Hiệu năng** (việc để lại từ PR #18): `createJob` và `getStatus` dùng chung `keys` (provider dựng một lần, `config.json` đọc một lần) cho cả lượt. Mục tiêu: tạo job khoảng 1–3.635 của một truyện 3.635 chương trong < 1 giây trên CI Linux.
- Sửa/tải lên văn bản cho một chương chưa có văn bản (kể cả `bi-khoa`) là được phép: chương có văn bản, `fetch_state = NULL`. *(quyết định của Claude)*

### 4.7 Cài đặt nguồn

- `config.json`: `"sources": { "webnovel-vn": { "enabled": true } }`. Thiếu khoá = bật *(quyết định của Claude)*.
- Màn Cài đặt có mục **"Nguồn truyện"**: mỗi nguồn một dòng (tên, địa chỉ, công tắc).
- Nguồn tắt: Discover không hiện và không tìm trên nó; **`runDownloads` không gọi tới nó** (truyện của nó chờ, màn hình truyện ghi "Nguồn đang tắt"). Bật lại thì tải tiếp. *(quyết định của Claude)*
- Xuất/nhập cài đặt mang theo `sources`.

### 4.8 Giao diện

**Thanh bên:** thêm mục **Discover** (giữa "Thư viện" và "Hàng chờ").

**Tab Discover** (theo mock ở định hướng 5.4):

```
Discover   [ Tìm trên mọi nguồn…              ] (Enter)
── webnovel.vn · Bảng xếp hạng ──────────────
[bìa][bìa][bìa][bìa][bìa]  →
── webnovel.vn · Truyện mới ra mắt ──────────
[bìa][bìa][bìa][bìa][bìa]  →
```

- Đề xuất tải một lần mỗi lần mở app (cache trong bộ nhớ main 1 giờ), có nút làm mới.
- Tìm kiếm khi bấm Enter: renderer gọi riêng từng nguồn đang bật (`discoverSearch(sourceId, q)`), nên nguồn nào về trước hiện trước; nguồn lỗi hiện một dòng lỗi riêng ở khối của nó. Ô tìm rỗng → quay lại đề xuất.
- **Ảnh bìa:** renderer không gọi mạng được (CSP `img-src 'self' data:`). Main tải ảnh qua client lịch sự và trả data URL; cache trong bộ nhớ (tối đa khoảng 200 ảnh *(quyết định của Claude)*). Ảnh chưa về hiện khung giữ chỗ.
- **Chi tiết truyện** (bấm một bìa; hộp thoại hoặc khung bên, người xây dựng chọn theo phong cách A):

```
[bìa]  Huyền Giám Tiên Tộc
       Quý Việt Nhân · Tiên Hiệp · 3.635 chương
       Chỉ tải chương miễn phí (thường khoảng 20 chương đầu).
       <mô tả>
       [Lưu vào thư viện]        hoặc   Đã lưu · [Mở truyện]
```

  "≈ N chương miễn phí" của mock gốc bị bỏ: mục lục không cho biết chương khoá, muốn biết phải mở từng chương *(quyết định của Claude, khác định hướng 5.4)*.

**Màn hình truyện (truyện từ nguồn):**

```
Huyền Giám Tiên Tộc · webnovel.vn · 3.635 chương (đã tải 20, 3.615 bị khoá, 0 lỗi)
Đang tải mục lục 37/182 …            hoặc   [Thử lại các chương lỗi]  · [Tải tiếp] khi có lỗi cấp truyện
```

- Mỗi chương thêm nhãn: **Chưa tải**, **Đang tải**, **Bị khoá**, **Lỗi tải** (rê chuột/nhấn để xem lý do, nút **Thử lại**). Chương chưa có văn bản không chọn được để tạo audio; ô "Từ chương … đến …" vẫn nhận mọi vị trí và báo số bỏ qua.
- Lỗi cấp truyện hiện thành một dải báo trên đầu danh sách với câu tương ứng (4.2) và nút **Tải tiếp**.
- Truyện từ nguồn vẫn sửa, xoá, thêm chương `.txt`, đổi thứ tự như truyện thường, **trừ hai điều** *(quyết định của Claude)*:
  - **Khi `toc_done = 0`** (đang tải mục lục lần đầu): không cho xoá chương, đổi thứ tự hay thêm chương `.txt` (nút mờ, ghi "đang tải mục lục"). Lý do: mục lục được tải lại từ trang 1 sau khi thoát app, nên chương vừa xoá sẽ quay lại, và chương chèn vào làm lệch vị trí so với nguồn. Sau khi mục lục xong thì không còn giới hạn; xoá một chương từ nguồn là xoá hẳn trong 6a (6a không tải lại mục lục). **6b** cần ghi nhớ chương đã xoá (bia mộ theo `source_url`, migration 11) để "kiểm tra chương mới" không thêm lại nó.
  - **Địa chỉ nguồn của truyện bị khoá** trong popup sửa truyện (`setStory` từ chối đổi `sourceUrl` khi `source IS NOT NULL`): đổi nó sẽ đụng chỉ mục duy nhất và trỏ việc tải sang truyện khác.
- Vị trí chương khớp số thứ tự ở nguồn chỉ khi người dùng không đổi thứ tự hay thêm chương; đó là lựa chọn của họ, app không giữ.
- Với 3.635 chương, danh sách phải cuộn mượt. Nếu màn hình hiện tại không chịu được, người xây dựng thêm hiển thị theo cửa sổ (chỉ vẽ dòng đang thấy) *(quyết định của Claude)*.

**Màn hình Hàng chờ:** thêm khối **"Tải chương"** phía trên các job TTS: mỗi truyện đang có việc tải một dòng ("Huyền Giám Tiên Tộc · Tải mục lục 37/182" / "Tải chương 12/20 · 0 lỗi"), bấm thì mở truyện. Không có job trong bảng `jobs`.

**Thư viện:** thẻ truyện từ nguồn có nhãn nhỏ "webnovel.vn" và, khi đang tải, "đang tải".

### 4.9 IPC *(tên: quyết định của Claude)*

`discoverSources()`, `discoverSuggestions(sourceId, refresh?)`, `discoverSearch(sourceId, query)`, `discoverStory(sourceId, url)` (trả thêm `savedSlug`), `discoverCover(url)` (data URL), `discoverSave(sourceId, url)`, `setSourceEnabled(sourceId, on)`, `retryFetch(chapterId)`, `retryFetchFailed(slug)`, `resumeFetch(slug)`, và sự kiện `downloads`. Mọi lệnh kiểm đầu vào như các lệnh hiện có; `url` phải thuộc nguồn (`owns`).

### 4.10 Test, e2e, smoke

- **Lõi nguồn:** parser `webnovel-vn` trên fixture (đề xuất, tìm kiếm, không tìm thấy, chi tiết, mục lục trang đầu/cuối, chương mở, chương khoá); xoá một bộ chọn bắt buộc khỏi fixture → `SourceLayoutChanged`.
- **Client lịch sự** với `fetch` giả và đồng hồ giả: 1 lượt cùng lúc, khoảng cách ≥ 1 s, `Retry-After`, lùi 4 lần rồi `SourceTransient`, `robots.txt` cấm → `SourceRefused` mà không gửi yêu cầu, ưu tiên lượt tương tác, chuyển hướng sang host khác → `SourceRefused`, user-agent đúng.
- **`runDownloads`** với nguồn giả: mục lục nhiều trang thêm đúng thứ tự, chạy lại không trùng; dừng giữa chừng rồi chạy lại tải tiếp đúng chương; quy tắc 5 khoá liên tiếp; kiểm nội dung (ngắn, có khung khoá) → `loi-tai`; `SourceRefused` dừng truyện; `autoJob` bật vẫn không có job; truyện bị xoá giữa chừng; nguồn tắt thì không gọi.
- **Migration 9 → 10:** dựng DB bằng đúng SQL của bước 9 (có dữ liệu: truyện, chương có audio, job), mở bằng bản mới → dữ liệu còn nguyên, cột mới có giá trị mặc định, `user_version = 10`. Có một case ở chế độ WAL (việc để lại từ PR #18).
- **`createJob`** bỏ qua chương chưa có văn bản; test hiệu năng 3.635 chương.
- **E2e flow mới** (`scripts/e2e/flows/discover.mjs`): một máy chủ HTTP cục bộ phát fixture; địa chỉ gốc của nguồn đổi bằng biến môi trường chỉ dùng cho test (ví dụ `N2A_SOURCE_BASE_webnovel-vn`, chỉ đọc khi không đóng gói hoặc khi có `N2A_E2E`, người xây dựng chọn cách an toàn). Flow: mở Discover thấy hai hàng; tìm kiếm; mở chi tiết; lưu; màn hình truyện hiện chương tải dần, chương khoá có nhãn; tạo audio "1 đến hết" báo bỏ qua chương chưa có nội dung; thoát giữa lúc tải rồi mở lại thì tải tiếp.
- **Smoke:** thêm bước mở một thư viện schema 9 và kiểm nó được nâng lên 10.
- **E2e bản đóng gói:** kiểm `node-html-parser` có trong gói (gọi một lệnh Discover với máy chủ cục bộ, hoặc một lệnh nội bộ phân tích chuỗi HTML).

### 4.11 Tài liệu

`docs/thiet-ke-he-thong.md` (module `core/sources`, `runDownloads`, schema 10, luật boundaries), `docs/nghiep-vu.md` (kiểm nội dung trước khi nhận, quy tắc 5 khoá), README cho người dùng (Discover, chỉ chương miễn phí, nguồn tắt/bật), AGENTS.md (fixture không chứa văn bản thật, `test:network`), ROADMAP.

## 5. Thứ tự làm *(quyết định của Claude)*

1. Schema 10 + bất biến `fetch_state`; `createJob`/`getStatus` bỏ qua chương chưa có văn bản và dùng chung `keys`.
2. `core/sources`: kiểu, lỗi, client lịch sự, luật boundaries.
3. Script lấy fixture + nguồn `webnovel-vn` + test mạng.
4. `runDownloads` + `saveFromSource` trong lõi.
5. `Controller`/IPC: chạy và dừng `runDownloads`, lệnh Discover, cài đặt nguồn.
6. Renderer: tab Discover, cài đặt nguồn.
7. Renderer: màn hình truyện (nhãn, dải lỗi, thử lại), khối "Tải chương" ở Hàng chờ, nhãn ở Thư viện.
8. E2e flow, smoke, e2e đóng gói, tài liệu.

## 6. Điều kiện hoàn thành

1. `npm run check` xanh trên Linux; CI `windows-latest`, `installer`, `e2e-app` xanh trên PR.
2. Thư viện giai đoạn 5 mở được bằng bản mới, dữ liệu nguyên vẹn (test migration + smoke).
3. Flow `discover.mjs` xanh: lưu một truyện từ máy chủ fixture, chương mở có văn bản, chương khoá có nhãn, không có job audio nào được tạo, thoát giữa chừng rồi tải tiếp.
4. Không lưu được trang khoá/trang lỗi làm văn bản (test lõi).
5. Client lịch sự đúng các luật ở 4.2 (test lõi).
6. `npm run test:network` xanh trên máy người xây dựng tại thời điểm mở PR (ghi kết quả vào mô tả PR).
7. Fixture không chứa văn bản truyện thật (người review kiểm).
8. Tạo job khoảng 1–3.635 < 1 giây (test).

## 7. Rủi ro

- **webnovel.vn đổi giao diện** → `SourceLayoutChanged` ồn ào + test mạng phát hiện sớm. Chấp nhận phải cập nhật app.
- **Nguồn đổi chính sách** (chặn `n2a`, đổi `robots.txt`) → `SourceRefused`, không lách. Chấp nhận mất nguồn.
- **Chương miễn phí không liền một khối** (ví dụ chương khuyến mãi ở giữa): quy tắc 5 khoá liên tiếp có thể bỏ sót. Chấp nhận trong 6a; 6b kiểm lại chương khoá.
- **`node:sqlite` đồng bộ trong main:** mỗi chương một giao dịch ngắn, nên không đáng kể; nếu e2e thấy giao diện giật thì chuyển `runDownloads` sang `utilityProcess` (hướng B, lõi đã sẵn).
- **Danh sách 3.635 chương** trên màn hình truyện có thể chậm: mục 4.8.

## 8. Để lại cho người xây dựng

- Bộ chọn chính xác cho tác giả, mô tả, thể loại, khối đề xuất, kết quả tìm kiếm, trang "không tìm thấy", và rác cần lọc: lấy từ fixture.
- Cách lấy số chương trên trang chi tiết (4.3).
- Hộp thoại hay khung bên cho chi tiết truyện; bố cục cụ thể theo phong cách A.
- Biến môi trường đổi địa chỉ nguồn cho e2e và cách giữ nó không có tác dụng ở bản người dùng.
- Có tách phần phân loại lỗi mạng chung giữa `core/providers` và `core/sources` hay không.
