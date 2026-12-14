# n2a — Giai đoạn 6b: Giữ truyện khớp với nguồn

Ngày: 2026-12-14
Liên quan: [Định hướng mới §5.4](2026-12-13-dinh-huong-moi-design.md) · [Giai đoạn 6a](2026-12-13-giai-doan-6a-discover-design.md) · [Làm lại giao diện](2026-12-14-lam-lai-giao-dien-design.md)

Ký hiệu: người dùng giao cho Claude tự quyết toàn bộ các điểm còn mở của 6b (2026-12-14). Mọi lựa chọn không có trong định hướng §5.4 đều là *(quyết định của Claude)*. Người xây dựng được đổi nếu có lý do, và phải ghi lý do lại.

## 1. Mục đích

6a đã đưa truyện từ webnovel.vn vào thư viện. Nhưng truyện đăng dần thì nguồn vẫn tiếp tục thay đổi:
- có chương mới;
- chương khoá được mở miễn phí (chương khuyến mãi, hoặc tường khoá lùi về sau);
- tác giả sửa nội dung hay tiêu đề;
- nguồn gỡ hoặc đổi thứ tự chương.

6b giữ truyện trong thư viện khớp với nguồn. Điều kiện là không âm thầm làm mất công người dùng đã làm: chương sửa tay, chương đã xoá, audio đã có.

**Thực tế của webnovel.vn** (đã khảo sát ở 6a):
- Khoảng 20 chương đầu miễn phí, phần còn lại khoá. Ví dụ Huyền Giám Tiên Tộc có 3.635 chương, 99% bị khoá.
- Mục lục không cho biết chương nào khoá. Có 20 mục mỗi trang, nên truyện lớn có 182 trang mục lục.
- Với nhịp lịch sự 1 lượt/giây, đọc hết mục lục mất khoảng 3 phút. Mở từng chương khoá thì mất khoảng 1 giờ.

Vì vậy thiết kế giữ chi phí một lần kiểm ở mức: một lượt đọc hết mục lục, cộng vài lượt mở chương.

## 2. Mục tiêu, không làm, phản mục tiêu

**Mục tiêu**
- **Kiểm tra với nguồn.** Kích hoạt bằng nút bấm. Nếu truyện bật "Tự kiểm" thì app tự kiểm khi mở và định kỳ trong lúc chạy. Một lần kiểm làm các việc sau:
  - thêm chương mới;
  - cập nhật tiêu đề đã đổi;
  - gắn nhãn chương không còn ở nguồn;
  - sắp lại theo thứ tự nguồn;
  - mở lại các chương khoá ở đầu tường khoá để lấy chương đã hết khoá.
- **Báo kết quả:**
  - nhãn "+N mới" ở thẻ truyện và màn hình truyện;
  - thông báo hệ thống khi cửa sổ đang ẩn;
  - một dòng tóm tắt sau mỗi lần kiểm.
- **"Tự tạo audio cho chương mới"** (theo từng truyện, mặc định tắt). Khi bật, chương có nội dung nhờ một lần kiểm được đưa vào hàng chờ audio.
- **Đồng bộ nội dung** cho mọi chương hoặc một khoảng chương:
  - tải lại văn bản và so với bản trong thư viện;
  - nội dung khác thì cập nhật, và audio cũ hiện cảnh báo lệch;
  - chương đã sửa tay thì không ghi đè, mà để người dùng chọn.
- **Nhớ chương đã xoá:** lần kiểm sau không thêm lại chương đó.

**Không làm**
- Đăng nhập, đọc chương đã mua, tiêu xu (giai đoạn sau).
- Tự đồng bộ nội dung định kỳ. Đồng bộ nội dung chỉ chạy khi người dùng bấm, vì nó mở lại từng chương có nội dung.
- Mở lại **mọi** chương khoá. Chỉ mở ở đầu tường khoá (mục 4.4).
- Cho người dùng chỉnh khoảng tự kiểm. Đây là một hằng số trong code.
- Thêm nguồn mới.
- Xem khác biệt (diff) giữa bản của người dùng và bản nguồn. Người dùng chỉ chọn giữ hay lấy bản nguồn.

**Phản mục tiêu** (chạy được vẫn tính là thất bại)
- Ghi đè văn bản hay tiêu đề người dùng đã sửa mà không hỏi.
- Gắn "không còn ở nguồn" hoặc sắp lại thứ tự dựa trên một mục lục **đọc dở hay đọc sai**, do bị ngắt giữa chừng hoặc nguồn đổi giao diện mà trả ít mục.
- Thêm lại chương người dùng đã xoá.
- Tự tạo audio hàng trăm chương sau một lần kiểm.
- Tự kiểm dồn dập: nhiều truyện cùng lúc, hoặc kiểm lại liên tục khi nguồn lỗi.
- Tự tạo lại audio khi nội dung đổi. Chỉ cảnh báo lệch, như quy tắc hiện có.
- Một lần kiểm bị ngắt (thoát app) để lại thư viện ở trạng thái nửa áp dụng.

## 3. Phương án

**Cách nhận ra thay đổi ở mục lục:**

| Hướng | Đánh giá |
|---|---|
| **A. Đọc hết mục lục mỗi lần kiểm, áp dụng một lần ở cuối** ✅ | Một đường code cho mọi trường hợp: chương mới, tiêu đề, không còn ở nguồn, thứ tự. Thay đổi được áp dụng trong một giao dịch khi đã đọc xong. Bị ngắt thì không áp dụng gì, lần sau kiểm lại. Tốn khoảng 3 phút cho truyện 182 trang, chạy ở nền với ưu tiên thấp. |
| B. Chỉ đọc vài trang mục lục cuối | Rẻ (1–2 lượt), nhưng chỉ thấy chương mới ở cuối. Không thấy chương bị gỡ, đổi tiêu đề, đổi thứ tự hay chèn giữa. Còn phải đoán trang cuối cũ ở đâu khi nguồn chèn chương. |
| C. B cho lần kiểm tự động, A cho lần kiểm bấm tay | Hai đường code, hai bộ quy tắc test. Lợi về chi phí không đáng: lần kiểm tự động chạy nền 12 giờ một lần. |

**Cách kiểm lại chương khoá:**

| Hướng | Đánh giá |
|---|---|
| **A. Mở lại từ chương khoá đầu tiên, dừng sau 5 chương liên tiếp vẫn khoá** ✅ | Cùng quy tắc 5 khoá của 6a. Bắt được trường hợp hay gặp là tường khoá lùi về sau. Thường tốn 5 lượt và thêm 1 lượt cho mỗi chương vừa hết khoá. |
| B. Mở lại mọi chương khoá | Khoảng 1 giờ mỗi truyện lớn, mỗi lần kiểm. Không lịch sự với nguồn. |
| C. Không kiểm lại | Bỏ sót chương hết khoá. Định hướng §5.4 yêu cầu tải chúng. |

Chương miễn phí nằm lẻ giữa vùng khoá (chương khuyến mãi) vẫn có thể bị bỏ sót. Để bù, màn hình truyện có nút "Thử mở lại" trên từng chương khoá (mục 4.4).

**Cách lưu "sửa tay":** cột `source_hash` lưu hash của văn bản lấy từ nguồn lần cuối. Chương được coi là sửa tay khi `text_hash ≠ source_hash`. Đây là cách định hướng §5.4 gợi ý. Không cần lưu bản sao văn bản nguồn.

## 4. Thiết kế

### 4.1 Schema 11 *(tên cột: quyết định của Claude)*

Thêm phần tử thứ ba vào `MIGRATIONS` (10 → 11):

```sql
ALTER TABLE stories ADD COLUMN auto_check INTEGER NOT NULL DEFAULT 1;   -- tự kiểm khi mở app và định kỳ
ALTER TABLE stories ADD COLUMN auto_audio INTEGER NOT NULL DEFAULT 0;   -- tự tạo audio chương mới
ALTER TABLE stories ADD COLUMN check_wanted INTEGER NOT NULL DEFAULT 0; -- có một lần kiểm đang chờ hoặc đang chạy
ALTER TABLE stories ADD COLUMN checked_at INTEGER;                       -- lần kiểm xong gần nhất (NULL = chưa kiểm)
ALTER TABLE stories ADD COLUMN check_error TEXT;                         -- lỗi tạm thời của lần kiểm gần nhất, chỉ để hiện
ALTER TABLE chapters ADD COLUMN source_hash TEXT;    -- hash văn bản lấy từ nguồn lần cuối; NULL = chưa từng lấy
ALTER TABLE chapters ADD COLUMN source_title TEXT;   -- tiêu đề ở mục lục nguồn lần cuối
ALTER TABLE chapters ADD COLUMN gone_at INTEGER;     -- không còn ở nguồn từ lúc này (NULL = còn)
ALTER TABLE chapters ADD COLUMN conflict_hash TEXT;  -- nguồn có bản khác, mà chương đã sửa tay: hash của bản nguồn đó
ALTER TABLE chapters ADD COLUMN sync_wanted INTEGER NOT NULL DEFAULT 0;  -- chờ đồng bộ nội dung
ALTER TABLE chapters ADD COLUMN auto_audio INTEGER NOT NULL DEFAULT 0;   -- có văn bản thì đưa vào hàng chờ audio
ALTER TABLE chapters ADD COLUMN is_new INTEGER NOT NULL DEFAULT 0;       -- chương mới/hết khoá chưa xem; "+N mới" = COUNT(is_new)
ALTER TABLE chapters ADD COLUMN force_open INTEGER NOT NULL DEFAULT 0;   -- "Thử mở lại": mở trang dù đang trong chuỗi khoá
CREATE TABLE source_removed (                        -- "bia mộ": chương từ nguồn người dùng đã xoá
  story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  source_url TEXT NOT NULL,
  PRIMARY KEY (story_id, source_url)
);
UPDATE chapters SET source_hash = text_hash, source_title = title
  WHERE fetch_state IS NULL AND source_url IS NOT NULL
    AND story_id IN (SELECT id FROM stories WHERE source IS NOT NULL);
UPDATE chapters SET source_title = title
  WHERE source_title IS NULL AND source_url IS NOT NULL
    AND story_id IN (SELECT id FROM stories WHERE source IS NOT NULL);
UPDATE stories SET checked_at = created_at WHERE source IS NOT NULL AND toc_done = 1;
```

- Migration coi mọi chương đã tải ở 6a là **chưa sửa tay**. Code 6a không phân biệt được, và 6a mới ra một ngày nên rủi ro thấp. Trường hợp người dùng đã sửa tay trước khi nâng cấp: lần đồng bộ đầu sẽ coi bản của họ là bản nguồn cũ, và nếu nguồn đổi nội dung thì bản sửa bị ghi đè. Spec chấp nhận rủi ro này và ghi nó vào mục 7.
- `checked_at = created_at`: truyện vừa lưu ở 6a không bị kiểm ngay khi mở app lần đầu sau nâng cấp, mà theo nhịp 12 giờ tính từ lúc lưu.
- **Bất biến mới:**
  - `conflict_hash IS NOT NULL` chỉ xảy ra khi chương có văn bản (`fetch_state IS NULL`).
  - `source_removed` chỉ chứa địa chỉ không còn chương nào trong truyện dùng.
- `LibraryTooOld` (1..8) và `LibraryTooNew` (> 11) giữ như cũ. Thư viện 9 và 10 được nâng lên 11.

**Chỗ phải ghi các cột mới:**
- `storeFetchedText` (tải lần đầu, hết khoá, thử lại) ghi `source_hash = sha256(text)`.
- `appendTocEntries` ghi `source_title` bằng tiêu đề trong mục lục.
- `updateChapter` (sửa hay tải lên văn bản) **không** đổi `source_hash`. Vì vậy chương thành "sửa tay" ngay khi văn bản khác bản nguồn.
- `setChapter` (đổi tiêu đề) không đổi `source_title`.
- `deleteChapter` của chương có `source_url`, trong truyện có `source`: thêm dòng vào `source_removed` trong cùng giao dịch.

### 4.2 Hàng việc với nguồn

Vẫn theo nguyên tắc của 6a: **việc được suy ra từ DB, không có bảng hàng chờ riêng**. `runDownloads` (6a) có thêm hai loại việc. Thứ tự ưu tiên toàn cục như sau; mỗi lúc chỉ một truyện mỗi nguồn:

1. **Tải** (6a): truyện có `toc_done = 0` hoặc còn chương `chua-tai` không bị `gone_at`.
2. **Kiểm**: truyện có `check_wanted = 1`, `toc_done = 1`, `fetch_error IS NULL`.
3. **Đồng bộ nội dung**: truyện có chương `sync_wanted = 1`.

Thêm điều kiện cho cả ba loại việc: nguồn đang bật và truyện không có `fetch_error`.

`nextPendingChapter` bỏ qua chương có `gone_at`, để chương bị gỡ khỏi nguồn không bị tải mãi thành 404.

**Ai đặt `check_wanted = 1`:**
- Nút "Kiểm tra chương mới".
- Bộ hẹn giờ trong `Controller`, khi mở thư viện và mỗi 10 phút sau đó. Nó đặt cờ cho truyện thoả mọi điều kiện:
  - `auto_check = 1`, `toc_done = 1`;
  - `checked_at IS NULL OR checked_at < now − 12 giờ`;
  - nguồn đang bật.

  *(12 giờ và 10 phút: quyết định của Claude. Mỗi truyện lớn tốn khoảng 185 lượt mỗi 12 giờ, tức trung bình chưa tới 1 lượt mỗi 3 phút.)*
- Lần kiểm lỗi tạm thời vẫn ghi `checked_at` (mục 4.3). Nhờ vậy bộ hẹn giờ không kiểm lại liên tục khi nguồn sập.

**Sự kiện mới:**
- `check-start`;
- `check-page` (trang/tổng);
- `check-done` (kèm tóm tắt, mục 4.3);
- `sync-chapter`;
- `sync-done` (kèm tóm tắt, mục 4.5).

Khối "Tải chương" ở màn Job hiện tiến độ của các việc này giống như việc tải.

**Dừng:** nút "Dừng" trên màn hình truyện xoá `check_wanted` và mọi `sync_wanted` của truyện, rồi huỷ việc đang chạy nếu nó thuộc truyện này. Lần kiểm đang đọc mục lục bị huỷ thì không áp dụng gì.

### 4.3 Kiểm tra với nguồn

Hàm lõi `checkStory(lib, source, story, ctx, onEvent)` *(tên: quyết định của Claude)* chạy trong `runDownloads`.

1. **Đọc hết mục lục** bằng `source.toc` (nguồn không đổi). Các mục được gom trong bộ nhớ, **chưa ghi gì**. Bị huỷ (abort) thì dừng, giữ `check_wanted = 1`, và lần sau đọc lại từ trang 1.
2. **Kiểm mục lục có tin được không.** Nếu một điều sau đúng thì không áp dụng gì:
   - mục lục rỗng;
   - có địa chỉ chương trùng nhau;
   - số mục còn khớp với chương đã biết **ít hơn một nửa** số chương từ nguồn đang có trong truyện. Chương đã biết là chương có `source_url` trong truyện và không bị `gone_at`.

   Khi đó app ghi `stories.fetch_error` với câu sau, rồi dừng truyện như lỗi `SourceLayoutChanged` của 6a: "Mục lục của webnovel.vn trả về ít chương bất thường (x/y), n2a không áp dụng thay đổi. Có thể trang đã đổi giao diện." *(Ngưỡng một nửa: quyết định của Claude.)*
3. **Áp dụng trong một giao dịch.** Mỗi mục được so theo `source_url`:
   - **Chương mới.** Điều kiện: địa chỉ chưa có trong truyện và không nằm trong `source_removed`. Chương được thêm với `fetch_state = 'chua-tai'` và `source_title` lấy từ mục lục. `auto_audio` lấy theo `stories.auto_audio`.
   - **Tiêu đề đổi.** Điều kiện: tiêu đề ở mục lục khác `source_title`.
     - Nếu `title = source_title` (người dùng chưa đổi tiêu đề): cập nhật cả `title` lẫn `source_title`.
     - Nếu người dùng đã đổi tiêu đề: chỉ cập nhật `source_title`, giữ tiêu đề của họ.
   - **Xuất hiện lại.** Chương có `gone_at` mà nay có lại trong mục lục: xoá `gone_at`.
   - **Không còn ở nguồn.** Chương có `source_url` nhưng không có trong mục lục: gắn `gone_at = now` (nếu chưa có). Không xoá chương, văn bản hay audio.
   - **Thứ tự.**
     - *Chương neo* là chương có `source_url` và không bị `gone_at`. Các chương neo được sắp theo thứ tự trong mục lục.
     - *Chương trôi* là chương thêm tay (không có `source_url`) hoặc chương có `gone_at`. Mỗi chương trôi đi theo chương neo đứng ngay trước nó trong thứ tự hiện tại. Chương trôi nằm trước mọi chương neo thì giữ ở đầu.
     - Chương mới cũng là chương neo, nên chương được nguồn chèn vào giữa sẽ nằm đúng chỗ.
     - Nếu vị trí có đổi thì ghi lại `position`.
   - `checked_at = now`; `check_error = NULL`; `is_new = 1` cho chương mới.

   Sau giao dịch: nếu tiêu đề hay vị trí có đổi thì gọi `syncNames` để đổi tên file trong `out/`. Theo quy tắc hiện có, đổi thứ tự không làm audio lỗi thời.
4. **Tải chương mới:** dùng `drain` của 6a, giữ nguyên quy tắc 5 khoá liên tiếp tính từ DB. Hệ quả: chương mới nằm sau 5 chương khoá được suy ra là khoá mà không mở trang.
5. **Mở lại tường khoá:**
   - Lấy các chương `bi-khoa` không có `gone_at`, theo `position`, bắt đầu từ chương khoá đầu tiên.
   - Mở từng chương:
     - `ok` và qua kiểm nội dung: lưu văn bản (như 6a, ghi `source_hash`). Đây là một chương "hết khoá".
     - Vẫn `locked`: cập nhật `fetched_at`, tăng chuỗi khoá.
     - Lỗi: tính như 6a. `SourceRefused`/`SourceLayoutChanged` dừng truyện; lỗi tạm thời ghi `check_error` rồi kết thúc lần kiểm.
   - Dừng sau 5 chương liên tiếp vẫn khoá, hoặc khi hết chương khoá.
   - Chương hết khoá có `auto_audio` khi truyện bật "Tự tạo audio chương mới". Chương hết khoá được đặt `is_new = 1`.
6. **Tự tạo audio.**
   - Khi `storeFetchedText` lưu văn bản cho chương có `auto_audio = 1`: đưa chương vào job tự động (`addToAutoJob`, có sẵn), rồi xoá cờ.
   - **Mỗi lần kiểm đưa tối đa 50 chương vào hàng chờ.** Phần vượt quá thì xoá cờ mà không đưa vào. Tóm tắt ghi "N chương mới chưa tạo audio (vượt giới hạn 50 chương mỗi lần), tạo bằng tay". *(Con số 50: quyết định của Claude.)*
   - Cài đặt chung `autoJob` không ảnh hưởng tới tuỳ chọn này. Lần lưu đầu từ Discover vẫn không bao giờ tạo audio (6a).
7. **Tóm tắt** (sự kiện `check-done`):
   - Nội dung: `{ added, addedLocked, unlocked, retitled, gone, back, reordered, queued, skippedAudio }`.
   - Màn hình truyện hiện một dòng, ví dụ "Đã kiểm 07:10: +3 chương mới (3 bị khoá), 1 chương hết khoá, 1 đổi tiêu đề". Không có gì thì hiện "Đã kiểm 07:10: không có gì mới".
   - Thông báo hệ thống (cơ chế `queue-notify`) chỉ gửi khi cửa sổ đang ẩn **và** có chương mới hoặc chương hết khoá: "Huyền Giám Tiên Tộc: +3 chương mới". Một lần kiểm tự động lúc mở app có thể làm xong nhiều truyện liền nhau; khi đó các thông báo trong vòng 1 phút được gộp thành một ("3 truyện có chương mới").

**Lỗi khi kiểm:**
- `SourceRefused`/`SourceLayoutChanged`: ghi `fetch_error` và dừng truyện, như 6a. Dải lỗi và nút "Tải tiếp" đã có.
- Lỗi tạm thời (`SourceTransient`, `SourceNotFound` ở trang mục lục):
  - ghi `check_error`, `checked_at = now`, `check_wanted = 0`;
  - **không** chặn việc tải;
  - màn hình truyện hiện "Lần kiểm 07:10 không xong: <lý do>".

### 4.4 Chương khoá: thử mở lại bằng tay

Chương `bi-khoa` có thêm nút **"Thử mở lại"**. Nút đặt chương về `chua-tai` và xoá dấu suy ra. Để `drain` thực sự mở trang này thay vì suy ra là khoá theo chuỗi 5 khoá, `drain` có thêm một trường hợp: chương được đặt lại bằng tay thì luôn mở. Cờ bằng tay là cột `chapters.force_open`. Chương này không được tính vào chuỗi khoá.

### 4.5 Đồng bộ nội dung

Nút **"Đồng bộ nội dung ▾"** có hai lựa chọn: "Tất cả chương" và "Khoảng chương…" (dùng lại ô "Từ … đến …"). Lệnh đặt `sync_wanted = 1` cho các chương thoả mọi điều kiện: trong phạm vi đã chọn, có `source_url`, có văn bản (`fetch_state IS NULL`), không bị `gone_at`. Trước khi chạy, app báo số chương và thời gian ước tính: "Đồng bộ 1.842 chương, khoảng 31 phút". Nút "Dừng" có tác dụng trong lúc chạy.

Với từng chương `sync_wanted`, theo `position`:
1. Mở chương bằng `source.chapter`.
   - Kết quả `locked`: giữ nguyên. Tóm tắt ghi "N chương nay bị khoá ở nguồn, giữ bản đã có".
   - `SourceNotFound`, hay văn bản không qua kiểm nội dung: giữ nguyên, ghi vào tóm tắt lỗi.
   - `SourceRefused`/`SourceLayoutChanged`: dừng như 6a.
2. Với văn bản `ok`, đặt `h = sha256(normalizeStoredText(text))` rồi xét theo thứ tự sau:

| Điều kiện | Xử lý |
|---|---|
| `h = text_hash` | Giống hệt. Đặt `source_hash = h`, xoá `conflict_hash`. |
| `h = source_hash` | Nguồn không đổi. Bản trong thư viện khác do người dùng sửa, nên giữ nguyên. |
| `text_hash = source_hash` (chưa sửa tay) | Nguồn đổi. Ghi văn bản mới (file tạm rồi đổi tên), `text_hash = source_hash = h`. Audio cũ tự thành **lệch** vì `audio_text_hash` khác. Không tạo lại audio. |
| Còn lại (đã sửa tay, nguồn cũng đổi) | Không ghi đè. Đặt `conflict_hash = h`. Chương hiện nhãn **"Khác nguồn"**. |

   Việc ghi dùng điều kiện `WHERE text_hash = <giá trị lúc đọc>`, để lần sửa của người dùng xảy ra giữa chừng không bị đè. Điều kiện không khớp thì bỏ qua chương này.
3. Xoá `sync_wanted`.

**Xử lý "Khác nguồn"** (trong ngăn chương):
- **"Dùng bản từ nguồn"**: tải lại chương (một lượt, ưu tiên tương tác), ghi đè văn bản, `source_hash = text_hash = hash mới`, xoá `conflict_hash`.
- **"Giữ bản của tôi"**: `source_hash = conflict_hash`, xoá `conflict_hash`. Lần đồng bộ sau sẽ rơi vào dòng 2 của bảng nếu nguồn không đổi nữa.
- Người dùng tự sửa văn bản cho giống hệt bản nguồn: lần đồng bộ sau rơi vào dòng 1.

**Tóm tắt** (`sync-done`): "Đồng bộ 20 chương: 2 cập nhật (2 audio lệch), 1 khác nguồn, 17 giống hệt".

Đồng bộ nội dung **không** đọc mục lục. Tiêu đề, thứ tự và chương bị gỡ thuộc về lần kiểm (4.3).

### 4.6 Chương đã xoá

- Xoá chương từ nguồn thì ghi bia mộ (4.1). Lần kiểm sau không thêm lại chương đó.
- Menu ⋯ của truyện có mục **"Thêm lại chương đã xoá (N)"**. Mục này xoá bia mộ của truyện rồi đặt `check_wanted = 1`. Chương được thêm lại ở đúng thứ tự nguồn (4.3 bước 3) và tải lại văn bản. Audio cũ của chương đã xoá thì không quay lại.
- Giới hạn "không xoá, không đổi thứ tự khi `toc_done = 0`" của 6a giữ nguyên. Sau 6b, xoá chương trong lúc đang kiểm vẫn an toàn: giao dịch ở bước 3 đọc lại DB và bỏ qua địa chỉ có bia mộ.

### 4.7 Giao diện

**Màn hình truyện từ nguồn**, phần đầu, thêm một hàng công cụ và một dòng trạng thái:

```
Huyền Giám Tiên Tộc · webnovel.vn · 3.638 chương (đã tải 21, 3.617 bị khoá)
[Kiểm tra chương mới] [Đồng bộ nội dung ▾]   ☑ Tự kiểm   ☐ Tự tạo audio chương mới
Đã kiểm 14/12 07:10: +3 chương mới (3 bị khoá), 1 chương hết khoá · [Đã xem]
— khi đang chạy —
Đang kiểm mục lục 37/182 …  [Dừng]        /   Đang đồng bộ 12/20 …  [Dừng]
```

- Mở màn hình truyện **không** tự xoá "+N mới", vì người dùng có thể chưa kịp xem. Nút "Đã xem" mới đặt `is_new = 0` cho cả truyện. Trong bộ lọc "Tất cả", chương mới có chấm nhỏ "mới" cho tới khi bấm "Đã xem". Chấm "mới" và con số "+N" cùng lấy từ cột `chapters.is_new`, nên không lệch nhau (chốt trong plan).
- Hai ô chọn lưu ngay (`setSourceOptions`).
- Nút "Kiểm tra chương mới" bị mờ khi `toc_done = 0` hoặc khi đang kiểm.

**Nhãn chương mới**, theo kit trạng thái hiện có:
- **"Không còn ở nguồn"** (tone nhắc nhở).
  - Chương có văn bản: vẫn nghe được, nhóm theo audio như cũ, nhãn hiện kèm.
  - Chương không có văn bản: nhóm "Cần xử lý".
- **"Khác nguồn"**: nhóm "Cần xử lý". Ngăn chương có hai nút ở 4.5.
- Chương khoá: thêm nút "Thử mở lại" (4.4).

`chapterGroup` (`story-page.ts`) đổi như sau. Thứ tự xét hiện có giữ nguyên, thêm hai luật trước luật audio:
- `conflict` → `attn`;
- `gone` và không có văn bản → `attn`.

`GroupInput` có thêm `gone: boolean` và `conflict: boolean`.

**Thư viện:** thẻ truyện có nhãn **"+N mới"** khi có chương `is_new = 1`.

**Màn Job, khối "Tải chương":** mỗi truyện đang kiểm hay đang đồng bộ có một dòng ("Huyền Giám Tiên Tộc · Kiểm mục lục 37/182" / "Đồng bộ 12/20").

**Cài đặt:** không thêm gì. Các tuỳ chọn nằm ở từng truyện.

### 4.8 IPC *(tên: quyết định của Claude)*

- `checkSource(slug)`
- `syncSource(slug, range?)`: trả về số chương và thời gian ước tính, để renderer hỏi xác nhận trước khi gọi `confirm`. Cách gọi hai bước: người xây dựng chọn.
- `stopSourceWork(slug)`
- `setSourceOptions(slug, { autoCheck?, autoAudio? })`
- `markNewSeen(slug)`
- `resolveConflict(chapterId, "source" | "mine")`
- `retryLocked(chapterId)`
- `restoreRemoved(slug)`
- `storyView`/`storyPage` trả thêm: `autoCheck`, `autoAudio`, `checkedAt`, `checkError`, `newChapters`, `removedCount`, và cho mỗi chương `gone`, `conflict`.
- Sự kiện `downloads` mang thêm các loại ở 4.2.

Mọi lệnh kiểm đầu vào như hiện có. Lệnh dành cho truyện có nguồn mà gọi trên truyện thường thì trả `InputError`.

### 4.9 Test, e2e, smoke

**Lõi, `checkStory` với nguồn giả:**
- chương mới thêm đúng thứ tự và được tải;
- chương mới chèn giữa nằm đúng chỗ;
- bia mộ không bị thêm lại; "Thêm lại chương đã xoá" thêm lại;
- tiêu đề đổi: chưa sửa tay thì cập nhật, đã sửa tay thì giữ;
- không còn ở nguồn thì gắn nhãn, không xoá; xuất hiện lại thì bỏ nhãn;
- nguồn đổi thứ tự: chương neo theo nguồn, chương trôi giữ vị trí tương đối (có case chương trôi ở đầu); file `out/` được đổi tên;
- **bị huỷ giữa mục lục: DB không đổi**;
- mục lục rỗng, có địa chỉ trùng, ít hơn một nửa: không áp dụng, có `fetch_error`;
- lỗi tạm thời: `check_error`, không chặn việc tải, `checked_at` được ghi;
- tường khoá lùi 3 chương: mở 3 + 5 lượt, 3 chương có văn bản;
- `auto_audio`: chương mới và chương hết khoá vào job tự động, giới hạn 50, lần lưu đầu không có job;
- chương `gone` không bị `drain` tải.

**Lõi, đồng bộ:** đủ bốn dòng của bảng 4.5, có audio thành lệch, ghi có điều kiện khi người dùng sửa giữa chừng, "Dùng bản từ nguồn", "Giữ bản của tôi", chương nay bị khoá thì giữ, dừng giữa chừng.

**Lõi, khác:**
- bộ hẹn giờ chọn đúng truyện: `auto_check`, 12 giờ, nguồn tắt, `toc_done = 0`;
- `chapterGroup` với `gone`/`conflict`;
- `updateChapter` làm chương thành sửa tay; `deleteChapter` ghi bia mộ.

**Migration 10 → 11:** dựng DB bằng SQL của bước 9 và bước 10, có truyện từ nguồn với chương đã tải, chương khoá và chương thêm tay. Mở bằng bản mới, kiểm `source_hash`, `source_title`, `checked_at` được điền đúng, dữ liệu cũ còn nguyên. Có một case ở chế độ WAL.

**E2e** (`scripts/e2e/flows/source-check.mjs`):
- Máy chủ fixture của 6a có thêm **trạng thái thay được giữa chừng**: thêm chương, mở khoá một chương, đổi nội dung một chương, gỡ một chương.
- Flow:
  1. Lưu truyện. Đổi trạng thái máy chủ.
  2. Bấm "Kiểm tra chương mới". Thấy dòng tóm tắt, nhãn "+N mới", chương mới có văn bản, chương bị gỡ có nhãn.
  3. Sửa tay một chương, rồi "Đồng bộ nội dung". Chương sửa tay thành "Khác nguồn", chương kia cập nhật. "Giữ bản của tôi" bỏ nhãn.
  4. Thoát giữa lúc kiểm, mở lại: không có thay đổi nửa vời, và lần kiểm chạy lại.

**Smoke:** nâng schema 10 → 11.

### 4.10 Tài liệu

- `docs/thiet-ke-he-thong.md`: hàng việc với nguồn, `checkStory`, schema 11, bia mộ.
- `docs/nghiep-vu.md`: quy tắc đồng bộ (bảng 4.5), mục lục tin được, tường khoá, giới hạn 50.
- README: kiểm tra chương mới, tự kiểm, đồng bộ, "Khác nguồn".
- ROADMAP.

## 5. Thứ tự làm *(quyết định của Claude)*

1. Schema 11, cùng các chỗ ghi `source_hash`/`source_title`/bia mộ (4.1); `nextPendingChapter` bỏ qua `gone`.
2. `checkStory`: đọc mục lục, kiểm tin được, áp dụng (thêm, tiêu đề, gone, thứ tự), tải chương mới, tường khoá, `auto_audio`.
3. Đồng bộ nội dung và xử lý "Khác nguồn".
4. `runDownloads` ba loại việc, bộ hẹn giờ trong `Controller`, dừng, IPC, thông báo.
5. Renderer: hàng công cụ, dòng trạng thái, nhãn chương, ngăn chương, "+N mới" ở thư viện, khối Job.
6. E2e, smoke, tài liệu.

## 6. Điều kiện hoàn thành

1. `npm run check` xanh trên Linux. CI `windows-latest`, `installer`, `e2e-app` xanh trên PR.
2. Thư viện schema 10 mở được bằng bản mới, dữ liệu nguyên vẹn (test migration và smoke).
3. Flow `source-check.mjs` xanh.
4. Test lõi chứng minh các phản mục tiêu ở mục 2:
   - không ghi đè chương sửa tay;
   - mục lục đọc dở hay ít bất thường không làm đổi gì;
   - không thêm lại chương đã xoá;
   - tối đa 50 chương vào hàng chờ mỗi lần kiểm.
5. `npm run test:network` xanh tại thời điểm mở PR. Nếu cần, thêm case đọc hết mục lục của một truyện nhỏ.

## 7. Rủi ro

- **Chương sửa tay ở 6a, trước khi nâng cấp**, bị coi là bản nguồn (4.1). Chấp nhận, vì 6a mới ra một ngày. README ghi rằng nên đồng bộ trước khi sửa tay.
- **Chương khuyến mãi lẻ giữa vùng khoá** vẫn bị bỏ sót. Đường bù là "Thử mở lại" bằng tay.
- **Ngưỡng "ít hơn một nửa"** có thể chặn nhầm khi nguồn thật sự gỡ hơn nửa truyện. Khi đó người dùng thấy dải lỗi rõ ràng. Có thể thêm nút "Vẫn áp dụng" sau này nếu gặp thật.
- **Nhiều truyện lớn cùng tự kiểm** lúc mở app: các truyện được làm lần lượt (1 lượt/giây mỗi host), mỗi truyện mất khoảng 3 phút. Để việc tải (ưu tiên 1) không phải chờ hết các lần kiểm, `runDownloads` phải **chọn lại việc theo thứ tự ưu tiên sau mỗi truyện**. Hiện nay tập `skipped` của 6a chỉ cho mỗi truyện một lượt trong mỗi lần chạy. Tập này phải tính theo cặp (truyện, loại việc), nếu không thì một truyện vừa tải xong sẽ không được kiểm trong cùng lần chạy.
- **`node:sqlite` đồng bộ trong main:** giao dịch áp dụng mục lục 3.635 dòng vẫn ngắn (vài chục ms). Nếu e2e thấy giật thì xem lại cách ghi `position`.

## 8. Để lại cho người xây dựng

- Cách gọi hai bước của `syncSource` (ước tính rồi xác nhận).
- Câu chữ của tóm tắt và thông báo, bám theo ví dụ ở trên.
- Cách gộp thông báo trong 1 phút.
