# n2a — Giai đoạn 2: Thư viện, hàng đợi và CLI cho crawler

Ngày: 2026-11-30
Liên quan: [Roadmap](2026-11-30-n2a-roadmap-design.md) (mục 5.5, 5.6) · Trước: [1b](2026-11-30-n2a-phase-1b-design.md) · Sau: [3a](2026-11-30-n2a-phase-3a-design.md)

Ký hiệu như [giai đoạn 0](2026-11-30-n2a-phase-0-design.md).

## 1. Mục đích

Quản lý nhiều truyện, nhiều chương **hoàn toàn bằng CLI**, không cần app. Khi xong giai đoạn này, người dùng (và sau này là crawler) đã có thể dùng n2a hằng ngày qua terminal. App ở giai đoạn 3 chỉ là giao diện đắp lên cùng lõi thư viện này.

Mọi logic thư viện nằm trong `src/core/library/`, không nằm trong CLI, để app dùng lại.

## 2. Phạm vi

**Làm**
- Bố cục thư mục thư viện và `library.db` (SQLite), có cơ chế nâng phiên bản schema.
- Thêm/sửa truyện; thêm/cập nhật/đổi thứ tự chương; chống trùng theo URL nguồn.
- Trạng thái chương và phát hiện lệch phiên bản (nội dung hoặc thiết lập giọng/tốc độ).
- Worker chuyển thể lần lượt các chương cần làm. Toàn thư viện chỉ có một worker.
- Các lệnh CLI ở mục 3.6, có `--json` và mã thoát ổn định.

**Không làm**
- UI (giai đoạn 3a), vị trí nghe (giai đoạn 3b). Bảng vị trí nghe được thêm ở 3b qua cơ chế nâng schema.
- Phát hiện việc người dùng sửa tay file trong `text/` (roadmap 5.5).
- Lọc rác theo từng website (việc của crawler).
- Truy cập thư viện từ tiến trình Linux trong WSL (roadmap 5.5).

## 3. Thiết kế

### 3.1 Chọn thư viện thư viện

- Thư mục gốc được chọn bằng `n2a library init <thư mục>`. Lệnh này tạo `library.db` và ghi đường dẫn vào file cấu hình người dùng (`%APPDATA%\n2a\config.json` trên Windows; tương đương XDG trên Linux) *(quyết định của Claude)*. App ở giai đoạn 3 đọc cùng file này.
- Mọi lệnh nhận `--library <thư mục>` để ghi đè; biến môi trường `N2A_LIBRARY` cũng được. Thứ tự ưu tiên: tham số → biến môi trường → cấu hình.
- Không xác định được thư viện thì báo lỗi, mã thoát 2.

### 3.2 Bố cục thư mục

Theo roadmap 5.5:

```
<thư viện>/
  library.db
  <slug>/
    cover.jpg|png|gif
    text/<id>.txt
    out/00001 - <tiêu đề>.mp4
        00001 - <tiêu đề>.srt
  .work/<id-chương>/      # cache chunk của chương đang làm; xoá khi chương xong
```

- **Slug** *(quyết định của Claude)*: tạo từ tên truyện, bỏ dấu (`đ` → `d`), chữ thường, các từ nối bằng `-`. Bị trùng thì thêm `-2`, `-3`. Slug cố định sau khi tạo, đổi tên truyện không đổi slug. Slug không dấu để gõ trong terminal và truyền từ crawler cho dễ.
- **Tên file trong `out/`** giữ tiếng Việt có dấu (NFC). Bỏ ký tự cấm `<>:"/\|?*` và ký tự điều khiển, bỏ dấu chấm và khoảng trắng ở cuối, tránh tên dành riêng (`CON`, `PRN`, `AUX`, `NUL`, `COM1`…, `LPT1`…). Tiêu đề bị cắt cho tên file tối đa khoảng 80 ký tự. Tiền tố 5 chữ số là vị trí hiện tại (bắt đầu từ 1).
- **Tiêu đề chương**: lấy từ `--title` nếu có. Nếu không, lấy đoạn `heading` đầu tiên của văn bản (theo quy tắc tách đoạn hiện có).
- Lệnh thêm truyện chép ảnh bìa vào thư mục truyện, không tham chiếu file ngoài.

### 3.3 `library.db`

Schema phác thảo, tên cột chính xác do người xây dựng chốt:

- `stories`: id, slug, tên, URL nguồn, file ảnh, giọng, tốc độ, thời điểm tạo.
- `chapters`: id (số tự tăng, cố định), story_id, vị trí (số nguyên, liên tục từ 1 trong mỗi truyện), tiêu đề, URL nguồn (không bắt buộc, duy nhất trong mỗi truyện khi có), `text_hash`, trạng thái, lỗi gần nhất, tiến độ (`i/N`), yêu cầu tạo lại (cờ); thông tin video đã tạo gồm tên file, `video_text_hash`, `video_settings` (provider, giọng, tốc độ), thời lượng, thời điểm tạo.
- `worker`: một dòng duy nhất giữ khoá worker (mục 3.5).
- Phiên bản schema đặt bằng `PRAGMA user_version`, có các bước nâng cấp chạy tự động khi mở.
- Chế độ WAL, `busy_timeout`, giao dịch ngắn. Không giữ giao dịch trong lúc chờ TTS.

**Chọn thư viện SQLite:**
- Ưu tiên `node:sqlite` nếu nó ổn định (không cần cờ thử nghiệm) **trong cả** bản Node dùng cho CLI **và** bản Node bên trong Electron sẽ dùng ở giai đoạn 3.
- Nếu không, dùng `better-sqlite3`. Đây là module native, nên phải thêm bước build lại cho Electron ở giai đoạn 3.
- **Không dùng** SQLite WASM kiểu chạy trong bộ nhớ rồi ghi đè cả file (như `sql.js`). Cách đó không chịu được app và CLI cùng ghi.

Kết quả chọn được ghi vào `docs/thiet-ke-he-thong.md`.

### 3.4 Trạng thái chương

| Trạng thái | Nghĩa |
|---|---|
| `cho` | Chưa có video, đang chờ trong hàng đợi |
| `dang-lam` | Worker đang xử lý |
| `xong` | Có video |
| `loi` | Lần làm gần nhất thất bại; có lỗi gần nhất |

Ngoài ra còn cờ suy ra **lệch phiên bản**: chương đã có video, nhưng `text_hash` khác `video_text_hash`, hoặc thiết lập hiện tại của truyện khác `video_settings`. Chương lệch vẫn giữ video cũ, vẫn phát được, nhưng **không** tự vào hàng đợi.

**Hàng đợi** được suy ra, không có bảng riêng. Nó gồm các chương `cho`, `loi`, và các chương được bật cờ tạo lại. Thứ tự: theo truyện (thứ tự thêm truyện), rồi theo vị trí chương *(quyết định của Claude)*. Chương `loi` được thử lại ở lần chạy sau. Cache chunk vẫn còn, nên phần đã đọc không bị đọc lại.

### 3.5 Worker và khoá

- Worker lấy chương đầu hàng đợi và chạy pipeline của giai đoạn 1b. Đầu vào là văn bản `text/<id>.txt`, ảnh bìa và thiết lập của truyện. Đầu ra ghi vào `.work/` trước, xong mới chuyển vào `out/` với tên tính **tại thời điểm xong** (đề phòng chương bị đổi thứ tự trong lúc đang làm). Sau đó cập nhật DB và xoá video cũ nếu tên khác.
- Trước khi làm, worker chụp lại `text_hash` và thiết lập. Nếu nội dung bị sửa trong lúc đang làm, video ra được ghi nhận theo hash đã chụp, nên chương sẽ tự hiện lệch phiên bản.
- Cập nhật tiến độ `i/N` vào DB định kỳ (không phải mỗi chunk một giao dịch nếu chunk nhanh), để app hiển thị.
- **Một worker toàn thư viện** *(quyết định của Claude về cơ chế)*: khoá là một dòng trong bảng `worker`, gồm pid, tên tiến trình (`cli`/`app`) và thời điểm heartbeat. Worker gia hạn heartbeat khoảng mỗi 10 giây. Khoá quá 60 giây không được gia hạn thì coi như bỏ, tiến trình khác được lấy. Khi lấy lại khoá như vậy, các chương đang `dang-lam` được trả về `cho`.
- Lấy khoá không được thì CLI thoát ngay với **mã 3 ("bận")** và thông báo: worker nào đang chạy, từ bao giờ.
- **Khi edge bị chặn** *(quyết định của Claude)*: hai chương liên tiếp thất bại vì lỗi tạm thời thì worker dừng cả lượt chạy, mã thoát 1, thay vì đốt hết hàng đợi thành `loi`.
- Ctrl+C: dừng sạch, chương đang làm trở về `cho`, nhả khoá, mã thoát 130.

### 3.6 Lệnh CLI

Tên do người xây dựng chốt; dưới đây là đề xuất *(quyết định của Claude)*:

```
n2a library init <thư mục>
n2a story add --name <tên> [--source-url URL] [--cover FILE] [--voice V] [--rate R]   → slug
n2a story set <slug> [--name] [--cover FILE] [--voice V] [--rate R]
n2a chapter add <slug> [FILE | -] [--title T] [--source-url URL]                    → id
n2a chapter update <id> [FILE | -]
n2a chapter move <id> --to <vị trí>
n2a status [<slug>] [--outdated]
n2a run [--story <slug>]               # làm hàng đợi tới khi hết
n2a regen <id…> | --story <slug> --outdated   # bật cờ tạo lại; chạy bằng `run`
n2a convert …                          # như giai đoạn 1b, không qua thư viện
n2a voices …
```

- Mọi lệnh nhận `--json`. Ở chế độ này stdout chỉ có **một** đối tượng JSON (hoặc một dòng JSON mỗi sự kiện với `run`), còn tiến độ và lỗi dành cho người đọc đi ra stderr. Định dạng JSON được mô tả trong `docs/` và được coi là hợp đồng với crawler.
- Văn bản chương đọc bằng UTF-8 chặt từ file hoặc stdin (`-`), áp dụng BR-01. Văn bản không có chữ nào để đọc thì bị từ chối, mã thoát 2.
- **Chống trùng** (roadmap 5.6): `chapter add` có `--source-url` trùng một chương trong cùng truyện thì:
  - nội dung giống hệt (cùng hash sau khi dọn): không làm gì, trả về id cũ với `"action": "unchanged"`;
  - nội dung khác: cập nhật chương đó, trả `"action": "updated"`; nếu chương đã có video thì chuyển sang lệch phiên bản.

  Không có URL thì luôn thêm mới. Kết quả có `"action": "added"`.
- `chapter update` có nội dung giống hệt thì không làm gì.
- `story set` đổi giọng hoặc tốc độ thì các chương đã có video của truyện đó chuyển sang lệch phiên bản.
- `chapter move` đổi vị trí các chương liên quan và đổi tên file trong `out/` theo vị trí mới. Video không bị coi là lệch.
- `chapter add`/`update`/`move`/`story set` **không cần khoá worker**, và chạy được khi worker đang chạy.
- **Mã thoát:** 0 thành công; 1 lỗi xử lý; 2 lỗi đầu vào hoặc môi trường (gồm id/slug không tồn tại); **3 bận**; 130 bị ngắt.

### 3.7 Phân phối

Vẫn là gói zip CLI cho Windows như giai đoạn 1a, đặt `n2a.cmd` vào `PATH` bằng tay. Bộ cài ở giai đoạn 3c.

## 4. Điều kiện hoàn thành

Test tự động (provider `fake`, thư viện trong thư mục tạm) và kiểm tra trên máy Windows của người dùng:

1. `story add` rồi 3 lần `chapter add` (một lần từ stdin), sau đó `run`, cho ra đủ 3 cặp `out/0000k - <tiêu đề>.mp4/.srt`. `status --json` báo cả 3 chương `xong`.
2. `chapter update` một chương với nội dung khác thì `status` báo chương đó lệch phiên bản. Chạy `run` không làm lại chương đó. Chạy `regen <id>` rồi `run` thì **chỉ** chương đó được tạo lại, hết lệch.
3. `story set --voice` khác thì cả 3 chương báo lệch.
4. `chapter add` lại với cùng `--source-url` và cùng nội dung trả `unchanged`, không thêm chương. Khác nội dung thì trả `updated`, vẫn là 3 chương.
5. `chapter move` chương 3 lên vị trí 1 thì tên file trong `out/` đổi theo, không chương nào bị lệch, không chạy lại gì.
6. Hai tiến trình `run` chạy cùng lúc: tiến trình sau thoát với mã 3. Giết tiến trình đầu bằng kill thì sau 60 giây `run` mới lấy được khoá, chương dở trở về `cho`, và làm tiếp từ cache.
7. Ngắt `run` bằng Ctrl+C giữa một chương (trên Windows), chạy lại thì chương đó tiếp tục từ cache.
8. Trong khi `run` đang chạy, `chapter add` từ một terminal khác vẫn thành công, và chương mới được làm trong cùng lượt `run` hoặc lượt sau.
9. Tên truyện hoặc tiêu đề có ký tự cấm, tên dành riêng hoặc rất dài thì tạo ra tên file hợp lệ trên Windows (test chạy trên CI Windows).
10. Tài liệu `--json` và mã thoát đã có trong `docs/`.

## 5. Cách làm

Trước khi lập kế hoạch giai đoạn này, người dùng chốt có chuyển sang software factory hay không (mục 8 của roadmap).

## 6. Rủi ro

- **Tiếng Việt trong tham số dòng lệnh qua `n2a.cmd`**: file `.cmd` chạy trong `cmd.exe` có thể làm hỏng ký tự Unicode trong `%*`, tuỳ code page. Crawler nên truyền văn bản qua stdin hoặc file (đọc dạng byte UTF-8, không phụ thuộc code page). `--title` và `--name` có dấu phải được test qua `n2a.cmd` trên CI Windows. Nếu hỏng thì cần cách gọi khác (ví dụ `.exe` thật ở giai đoạn 3c, hoặc nhận tham số qua file).
- **stdout trên Windows** phải là UTF-8 khi có `--json`. Ghi bytes UTF-8, không phụ thuộc code page của console.

## 7. Để lại cho người xây dựng

Schema chính xác, thư viện SQLite (theo tiêu chí ở 3.3), tên lệnh và cờ, định dạng JSON, tần suất cập nhật tiến độ.
