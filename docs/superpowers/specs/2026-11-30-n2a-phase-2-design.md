# n2a — Giai đoạn 2: Thư viện, job và CLI cho crawler

Ngày: 2026-11-30
Liên quan: [Roadmap](2026-11-30-n2a-roadmap-design.md) (mục 5.5, 5.6) · Trước: [1b](2026-11-30-n2a-phase-1b-design.md) · Sau: [3a](2026-11-30-n2a-phase-3a-design.md)

> **[2026-12-13]** CLI và crawler bị bỏ; thư viện, job, khoá worker vẫn áp dụng cho app. Nền video của truyện và lý do lệch "nền" bỏ cùng `.mp4` theo chương. Chương từ nguồn (Discover) dùng lại `chapters.source_url`. Xem [định hướng mới 2026-12-13](2026-12-13-dinh-huong-moi-design.md), mục 5.1, 5.2, 5.4.

Ký hiệu như [giai đoạn 0](2026-11-30-n2a-phase-0-design.md). Phần ghi *(người dùng đồng ý)* là đề xuất của Claude đã được người dùng chốt trong buổi rà soát spec.

## 1. Mục đích

Quản lý nhiều truyện, nhiều chương **hoàn toàn bằng CLI**, không cần app. Khi xong giai đoạn này, người dùng (và sau này là crawler) đã có thể dùng n2a hằng ngày qua terminal. App ở giai đoạn 3 chỉ là giao diện đắp lên cùng lõi thư viện này.

Mọi logic thư viện nằm trong `src/core/library/`, không nằm trong CLI, để app dùng lại.

## 2. Phạm vi

**Làm**
- Bố cục thư mục thư viện và `library.db` (SQLite), có cơ chế nâng phiên bản schema.
- **CRUD đầy đủ** cho truyện và chương: thêm, xem, sửa, xoá; đổi thứ tự chương; chống trùng theo URL nguồn.
- Thiết lập mặc định của thư viện (giọng, tốc độ), truyện kế thừa khi không đặt riêng.
- Thumbnail và nền video của truyện, gồm thumbnail tự tạo khi truyện không có ảnh.
- Trạng thái video của chương và phát hiện lệch phiên bản (nội dung, giọng/tốc độ, nền video).
- **Job**: danh sách chương cần chuyển thể; hàng chờ job; một worker cho toàn thư viện; tạm dừng/tiếp tục.
- Các lệnh CLI ở mục 3.9, có `--json` và mã thoát ổn định.

**Không làm**
- UI (giai đoạn 3a), vị trí nghe (giai đoạn 3b). Bảng vị trí nghe được thêm ở 3b qua cơ chế nâng schema.
- Phát hiện việc người dùng sửa tay file trong `text/` (roadmap 5.5).
- Lọc rác theo từng website (việc của crawler).
- Truy cập thư viện từ tiến trình Linux trong WSL (roadmap 5.5).
- File audio riêng cho chương. Audio nằm trong `.mp4` (roadmap 5.4). Nếu cần thì sau này thêm lệnh "xuất audio".
- Đánh dấu chương đã nghe.

## 3. Thiết kế

### 3.0 Cấu trúc lõi

**Hướng phụ thuộc** bên trong `src/core/`:

```
core/library/   ──▶  core/pipeline  ──▶  core/text, core/providers/base, core/media, core/subtitles
  (store, jobs, worker,                   (không biết gì về tầng trên)
   naming, images, config)
```

- Mũi tên chỉ đi một chiều xuống dưới. `pipeline`, `text`, `providers`, `media`, `subtitles` **không được import** `core/library`. Nhờ vậy `n2a convert` (không qua thư viện) không kéo theo SQLite, và pipeline vẫn test được chỉ với provider `fake`.
- Chỉ `core/library/store` được import thư viện SQLite, giống quy tắc "chỉ `edge.ts` được import edge-tts".
- Pipeline chỉ làm việc với đường dẫn và tham số: văn bản vào, ảnh nền, thiết lập, thư mục làm việc, file ra. Việc tính tên file trong `out/` và cập nhật DB là của `library/worker`.
- Test ranh giới (giai đoạn 0, mục 3.3) thêm hai luật: các module tầng dưới không import `core/library`; package SQLite chỉ xuất hiện trong `core/library/store`.

**API chung cho CLI và app:**

- `core/library` xuất ra **một lớp thao tác duy nhất**, ví dụ `addStory`, `setStory`, `deleteStory`, `addChapter`, `updateChapter`, `setChapter`, `moveChapter`, `deleteChapter`, `getStatus`, `setDefaults`, `createJob`, `retryJob`, `cancelJob`, `pauseQueue`, `resumeQueue`, `runQueue`, `cleanCache` (tên do người xây dựng chốt). Mỗi thao tác là **một lời gọi trọn vẹn**, gồm cả các bước như chống trùng, thêm vào job tự động, đổi tên file.
- CLI (giai đoạn này) và main của Electron (giai đoạn 3a) chỉ làm phần vỏ: đọc tham số hoặc IPC, gọi thao tác, trình bày kết quả. Không bên nào được chứa quy tắc nghiệp vụ.
- **Kiểu kết quả là hợp đồng:** đối tượng mà thao tác trả về (ví dụ `{ id, action: "added" | "updated" | "unchanged", warnings: [] }`) chính là thứ được in ra ở `--json`. Không có tầng định dạng JSON riêng.
- **Lỗi có mã** (ví dụ `InputError`, `NotFound`, `Busy`, `ProcessingError`, `LibraryTooNew`). CLI đổi mã lỗi thành mã thoát (2, 2, 3, 1, 2), app đổi thành thông báo tiếng Việt. Bảng đổi lỗi nằm ở một chỗ cho mỗi bên.
- **Sự kiện tiến độ có một kiểu chung**, ví dụ `job-started`, `chapter-started`, `progress` (`i/N`), `chapter-done`, `chapter-failed`, `job-done`, `queue-paused` (kèm lý do), `stopped`. `runQueue` phát ra các sự kiện này. CLI `run --json` in mỗi sự kiện thành một dòng JSON, còn worker ở giai đoạn 3a gửi đúng các sự kiện đó qua `utilityProcess`.

### 3.1 Chọn thư viện

- Thư mục gốc được chọn bằng `n2a library init <thư mục>`. Lệnh này ghi đường dẫn vào file cấu hình người dùng (`%APPDATA%\n2a\config.json` trên Windows; tương đương XDG trên Linux) *(quyết định của Claude)*. App ở giai đoạn 3 đọc cùng file này.
  - Thư mục chưa có `library.db` thì tạo mới, kể cả khi thư mục không rỗng.
  - Thư mục đã có `library.db` thì chỉ đăng ký thư viện đó làm thư viện hiện tại, không báo lỗi *(người dùng đồng ý)*.
- Mọi lệnh nhận `--library <thư mục>` để ghi đè; biến môi trường `N2A_LIBRARY` cũng được. Thứ tự ưu tiên: tham số → biến môi trường → cấu hình.
- Không xác định được thư viện, hoặc thư mục không còn tồn tại, thì báo lỗi, mã thoát 2.
- **Thư viện mới hơn chương trình** *(người dùng đồng ý)*: `user_version` của DB lớn hơn số mà bản n2a đang chạy biết thì **từ chối mở**, báo "Thư viện được tạo bởi phiên bản n2a mới hơn, hãy cập nhật", mã thoát 2. Không bao giờ ghi vào DB của bản mới hơn.

### 3.2 Bố cục thư mục và tên

```
<thư viện>/
  library.db
  <slug>/
    thumbnail.jpg|png|gif     # ảnh hiện trong app và trên phím media
    background.jpg|png|gif    # nền trong video (ảnh tĩnh hoặc GIF lặp)
    text/<id>.txt
    out/00001 - <tiêu đề>.mp4
        00001 - <tiêu đề>.srt
  .work/<id-chương>/          # cache chunk của chương; xoá khi chương có video
```

- **Slug** *(quyết định của Claude, độ dài và trường hợp rỗng do người dùng đồng ý)*:
  - Tạo từ tên truyện: bỏ dấu (`đ` → `d`), chữ thường, các từ nối bằng `-`.
  - Dài tối đa 40 ký tự, cắt tại ranh giới từ.
  - Bỏ dấu xong không còn chữ Latin hay số nào (ví dụ tên tiếng Trung) thì slug là `truyen`.
  - Bị trùng thì thêm `-2`, `-3`.
  - Người dùng đặt được slug riêng bằng `--slug` khi thêm truyện. Slug riêng chỉ gồm `a-z`, `0-9`, `-`, dài tối đa 40, không trùng; sai thì mã thoát 2.
  - Slug cố định sau khi tạo, đổi tên truyện không đổi slug.
- **Tên file trong `out/`** giữ tiếng Việt có dấu (NFC). Bỏ ký tự cấm `<>:"/\|?*` và ký tự điều khiển, bỏ dấu chấm và khoảng trắng ở cuối, tránh tên dành riêng (`CON`, `PRN`, `AUX`, `NUL`, `COM1`…, `LPT1`…). Tiêu đề bị cắt cho tên file tối đa khoảng 80 ký tự. Tiền tố 5 chữ số là vị trí hiện tại (bắt đầu từ 1). Giữ tiền tố vị trí để xem bằng Explorer/VLC vẫn đúng thứ tự *(người dùng đồng ý)*.
- **Tiêu đề chương** *(người dùng đồng ý)*:
  - Lấy từ `--title` nếu có.
  - Nếu không, lấy đoạn `heading` đầu tiên của văn bản (theo quy tắc tách đoạn hiện có).
  - Không có `heading` thì lấy dòng không rỗng đầu tiên, cắt còn 80 ký tự.
  - `chapter update` không tự đổi tiêu đề. Tiêu đề chỉ đổi bằng `chapter set --title`, hoặc khi chống trùng có `--title` mới (mục 3.8).
  - Đổi tiêu đề chỉ đổi tên file trong `out/`, **không** làm video lệch, vì lời đọc tiêu đề lấy từ văn bản chứ không từ trường này.

### 3.3 Truyện: thumbnail, nền video và thiết lập

**Hai ảnh độc lập.** Mỗi truyện có:
- **Thumbnail**: hiện trong app và trên phím media. Đổi thumbnail **không** làm video lệch.
- **Nền video**: ảnh tĩnh hoặc GIF nằm trong video. Đổi nền **có** làm video lệch.

Ảnh được kiểm tra như `--image` ở giai đoạn 1b (ffprobe thấy stream `mjpeg`, `png` hoặc `gif`; đuôi file không quyết định). Lệnh thêm/sửa truyện chép ảnh vào thư mục truyện, không tham chiếu file ngoài.

**Khi thêm truyện:**
- Không có `--thumbnail` thì n2a **tự tạo thumbnail**: nền trắng, tên truyện màu đen, ở giữa, tự xuống dòng khi tên dài.
- Không có `--background` thì nền video là **bản sao của thumbnail tại thời điểm đó** (thumbnail do người dùng đưa hoặc thumbnail tự tạo). Truyện ghi lại cờ "nền chép từ thumbnail".

**Khi sửa truyện** *(người dùng đồng ý)*:
- Đổi thumbnail thì nền giữ nguyên, video không lệch. **Ngoại lệ:** truyện chưa có video nào và nền đang là bản chép từ thumbnail thì nền đổi theo, vì không có video nào bị lệch.
- Lệnh "dùng thumbnail làm nền" (`story set --background-from-thumbnail`; nút tương ứng trong app) chép thumbnail hiện tại sang làm nền, bất kể lúc nào. Các video đã có trở thành lệch.
- Đổi tên truyện mà thumbnail đang là ảnh tự tạo thì vẽ lại thumbnail. Nền giữ nguyên, trừ trường hợp ngoại lệ ở trên.

**Vẽ thumbnail tự tạo** *(người dùng đồng ý)*: bằng ffmpeg `drawtext` với **một file font đóng gói kèm** (font giấy phép mở có đủ dấu tiếng Việt, ví dụ Noto Sans). CLI và app cho cùng một kết quả. Font đi kèm gói zip và (ở 3c) bộ cài. CLI tìm font theo vị trí của chính bundle, không theo thư mục hiện hành.

**Thiết lập mặc định** (quyết định của người dùng; chi tiết *người dùng đồng ý*):
- `library.db` lưu một bộ mặc định cho thư viện: **giọng và tốc độ**. Không có nền mặc định.
- Giọng hoặc tốc độ của truyện để trống nghĩa là **kế thừa** mặc định. Bản mặc định ban đầu là `vi-VN-HoaiMyNeural`, tốc độ bình thường.
- Đổi mặc định thì mọi truyện đang kế thừa có video bị lệch (vì thiết lập thực tế của chúng đổi). Thao tác trả về số chương và số truyện bị ảnh hưởng, để app cảnh báo trước.
- Tốc độ được lưu ở một dạng chuẩn duy nhất, để phép so sánh lệch không báo nhầm (`1.0` với `+0%`). Dạng cụ thể do người xây dựng chốt.

**Kiểm tra mã giọng** *(người dùng đồng ý)*: khi lưu giọng của truyện hoặc của bộ mặc định, n2a lấy danh sách giọng từ edge để kiểm tra. Mã không có trong danh sách thì báo lỗi, mã thoát 2. Không có mạng thì vẫn lưu, kèm cảnh báo "chưa kiểm tra được giọng" (trong `warnings`).

### 3.4 `library.db`

Schema phác thảo, tên cột chính xác do người xây dựng chốt:

- `settings`: giọng mặc định, tốc độ mặc định, bật/tắt job tự động, trạng thái hàng chờ (đang chạy / tạm dừng kèm lý do `tay` hoặc `edge`).
- `stories`: id, slug, tên, URL nguồn, thumbnail (file, cờ tự tạo), nền video (file, hash, cờ chép từ thumbnail), giọng (có thể trống), tốc độ (có thể trống), thứ tự hiển thị, thời điểm tạo.
- `chapters`: id (số tự tăng, cố định), story_id, vị trí (số nguyên, liên tục từ 1 trong mỗi truyện), tiêu đề, URL nguồn (không bắt buộc, duy nhất trong mỗi truyện khi có), `text_hash`, thời điểm tạo/sửa; thông tin video đã tạo gồm tên file, `video_text_hash`, `video_settings` (provider, giọng, tốc độ, hash nền), thời lượng, thời điểm tạo; tên file mong muốn và cờ **chờ đổi tên** (mục 3.8).
- `jobs`, `job_items`: mục 3.6.
- `worker`: một dòng duy nhất giữ khoá worker (mục 3.7).
- `pending_deletes`: file trong `out/` cần xoá nhưng chưa xoá được (mục 3.8).
- Phiên bản schema đặt bằng `PRAGMA user_version`, có các bước nâng cấp chạy tự động khi mở (xem mục 3.1 cho trường hợp DB mới hơn).
- Chế độ WAL, `busy_timeout`, giao dịch ngắn. Không giữ giao dịch trong lúc chờ TTS.

**Chọn thư viện SQLite:**
- Ưu tiên `node:sqlite` nếu nó ổn định (không cần cờ thử nghiệm) **trong cả** bản Node dùng cho CLI **và** bản Node bên trong Electron sẽ dùng ở giai đoạn 3.
- Nếu không, dùng `better-sqlite3`. Đây là module native, nên phải thêm bước build lại cho Electron ở giai đoạn 3.
- **Không dùng** SQLite WASM kiểu chạy trong bộ nhớ rồi ghi đè cả file (như `sql.js`). Cách đó không chịu được app và CLI cùng ghi.

Kết quả chọn được ghi vào `docs/thiet-ke-he-thong.md`.

### 3.5 Văn bản, hash và trạng thái video của chương

**Văn bản chương** đọc bằng UTF-8 chặt từ file hoặc stdin (`-`), áp dụng BR-01. Văn bản không có chữ nào để đọc thì bị từ chối, mã thoát 2.

**Hash tính trên bản gốc** (quyết định của người dùng). Trước khi hash và lưu vào `text/<id>.txt`, chỉ bỏ BOM và đổi `\r\n` thành `\n` *(người dùng đồng ý)*. Ngoài ra giữ nguyên từng ký tự, kể cả khoảng trắng và dòng trống. Quy tắc dọn văn bản của pipeline thay đổi ở bản sau cũng không làm hash đổi.

**Trạng thái video** (suy ra, không lưu thành cột riêng):

| Trạng thái | Nghĩa |
|---|---|
| chưa có video | Chương chưa từng có video thành công |
| có video | Có video, khớp với nội dung và thiết lập hiện tại |
| lệch | Có video, nhưng khác ở ít nhất một lý do bên dưới. Video cũ vẫn giữ và vẫn phát được |
| mất file | DB ghi có video, nhưng file `.mp4` không còn trên đĩa |

**Lý do lệch** (có thể nhiều lý do cùng lúc):
- `noi-dung`: `text_hash` khác `video_text_hash`.
- `giong-toc-do`: giọng hoặc tốc độ thực tế của truyện (sau khi kế thừa mặc định) khác `video_settings`.
- `nen`: hash của file nền hiện tại khác hash nền trong `video_settings` (quyết định của người dùng).

Chương lệch **không** tự được làm lại. Muốn làm lại thì tạo job chứa chương đó (mục 3.6).

**Mất file** được kiểm tra khi xem trạng thái (`getStatus`). Thiếu `.srt` nhưng còn `.mp4` thì vẫn tính là có video; trạng thái kèm ghi chú "thiếu phụ đề".

### 3.6 Job

(Quyết định của người dùng; chi tiết *người dùng đồng ý*.)

**Job là một danh sách chương cố định** cần chuyển thể. Đơn vị nhỏ nhất là chương. Danh sách được chụp lúc tạo job; chương thêm vào sau không lọt vào job đó (trừ job tự động, xem dưới). Job không dựa trên điều kiện động.

**Cách tạo job:**
- **Chọn chương trong một truyện**: chọn tay một hay nhiều chương, kể cả chương đã có video.
- **Các chương chưa có video**: trong một truyện, hoặc trên cả thư viện (một job gồm chương của nhiều truyện).
- **Job tự động**: xem dưới.

Chương đã có video mà nằm trong job thì được làm lại và ghi đè video cũ. Vì vậy **tạo lại chương = tạo job chứa chương đó**. Không có cờ "yêu cầu tạo lại" hay lệnh `regen` riêng.

**Mỗi chương chỉ nằm trong một job chưa xong.** Chương đang nằm trong một job ở trạng thái `cho`, `dang-chay` hoặc `tam-dung` thì không được thêm vào job khác. Thao tác tạo job bỏ qua chương đó và báo trong kết quả, ví dụ "chương 5 đã có trong job #12". Nếu sau khi bỏ qua không còn chương nào thì không tạo job, mã thoát 2.

**Job tự động:**
- Bật/tắt bằng thiết lập của thư viện, mặc định **bật**.
- Khi bật, mỗi **chương mới** (thêm bằng CLI hay app) được đưa vào **job tự động đang mở**: một job tự động còn ở trạng thái `cho`. Chưa có thì tạo mới. Khi job đó bắt đầu chạy, nó đóng lại; chương mới sau đó vào một job tự động mới.
- Chương bị cập nhật nội dung (bằng `chapter update` hoặc chống trùng của crawler) và trở thành lệch thì **không** vào job tự động. Lệch thì người dùng quyết định.

**Trạng thái job:** `cho` · `dang-chay` · `tam-dung` (hàng chờ bị dừng khi job đang chạy) · `xong` · `xong-co-loi` · `da-huy`.

**Trạng thái của từng chương trong job:** `cho` · `dang-lam` (kèm tiến độ `i/N`) · `xong` · `loi` (kèm lỗi gần nhất) · `bo-qua` (chương đã bị xoá, hoặc đang nằm trong job khác khi chạy lại).

**Thứ tự chạy:**
- Các job chạy lần lượt theo thứ tự trong hàng chờ, mặc định theo thời điểm tạo.
- Người dùng đưa được một job đang chờ lên đầu hàng chờ.
- Trong một job, chương chạy theo thứ tự truyện, rồi theo vị trí chương, tính tại lúc lấy chương.

**Nội dung lấy tại lúc làm:** worker đọc văn bản, ảnh nền và thiết lập của chương **tại lúc bắt đầu làm chương đó**, không phải lúc tạo job.

**Khi một chương lỗi:** chương đó thành `loi`, job **chạy tiếp** các chương còn lại. Job kết thúc ở `xong-co-loi` nếu có chương lỗi. Trường hợp edge bị chặn thì khác: cả hàng chờ dừng (mục 3.7).

**Thao tác trên job:**
- **Chạy lại job**: đưa mọi chương `loi` của job về `cho`, job về `cho` và xếp cuối hàng chờ. Chương đã `xong` không bị làm lại. Muốn làm lại cả chương đã xong thì tạo job mới từ cùng danh sách.
- **Chạy lại một chương** trong job: đưa chương đó về `cho`; job đã xong thì về `cho` và xếp cuối hàng chờ.
- **Tạo job mới từ các chương lỗi** của một job.
- **Huỷ** job đang chờ hoặc đang chạy. Job đang chạy thì dừng **ngay**; chương đang làm về `cho` trong job đã huỷ, cache của nó được giữ.
- **Xoá** job đã xong hoặc đã huỷ.

Khi chạy lại, chương nào đang nằm trong một job chưa xong khác thì thành `bo-qua`, kèm số job kia.

**Lịch sử:** giữ tối đa 200 job đã kết thúc gần nhất (`xong`, `xong-co-loi`, `da-huy`). Job cũ hơn bị xoá tự động. Người dùng xoá tay được bất kỳ job đã kết thúc nào.

### 3.7 Worker, khoá và hàng chờ

**Worker làm một chương:**
- Lấy chương kế tiếp của job đầu hàng chờ, chạy pipeline của giai đoạn 1b. Đầu vào là `text/<id>.txt`, ảnh nền và thiết lập thực tế của truyện, chụp lại tại lúc bắt đầu (mục 3.6).
- Đầu ra ghi vào `.work/` trước, theo thứ tự ghi của giai đoạn 1b (mục 3.5). Xong mới chuyển vào `out/` với tên tính **tại thời điểm xong**, đề phòng chương bị đổi thứ tự hay đổi tiêu đề trong lúc đang làm. Sau đó cập nhật DB và xoá video cũ nếu tên khác (mục 3.8).
- Video được ghi nhận theo `text_hash` và thiết lập đã chụp. Nếu nội dung hay thiết lập bị sửa trong lúc đang làm thì chương sẽ tự hiện lệch.
- Cập nhật tiến độ `i/N` vào DB định kỳ (không phải mỗi chunk một giao dịch nếu chunk nhanh), để app hiển thị.
- Chương có video thì xoá cache `.work/<id>/` của nó.

**Một worker toàn thư viện** *(quyết định của Claude về cơ chế; các điểm sau người dùng đồng ý)*:
- Khoá là một dòng trong bảng `worker`, gồm pid, thời điểm tiến trình khởi động (để giảm rủi ro pid bị dùng lại), tên tiến trình (`cli`/`app`) và thời điểm heartbeat.
- **Chỉ giữ khoá khi đang thực sự chạy job.** Hàng chờ rỗng hoặc đang tạm dừng thì nhả khoá.
- Worker gia hạn heartbeat khoảng mỗi 10 giây. Mỗi lần gia hạn, và **trước khi ghi kết quả một chương**, worker kiểm tra khoá còn là của mình. Mất khoá (ví dụ máy ngủ quá 60 giây, tiến trình khác đã lấy) thì bỏ chương đang làm, không ghi gì vào `out/` hay DB, rồi thoát.
- Khoá quá 60 giây không được gia hạn thì coi như bỏ, tiến trình khác được lấy. Khoá thuộc một tiến trình **đã chết** (pid không còn, hoặc pid đã thuộc tiến trình khởi động lúc khác) thì lấy **ngay**, không chờ 60 giây.
- Khi lấy lại khoá bị bỏ, các chương đang `dang-lam` được trả về `cho`, job đang chạy giữ nguyên vị trí đầu hàng chờ.
- Lấy khoá không được thì CLI thoát ngay với **mã 3 ("bận")** và thông báo: worker nào đang chạy, từ bao giờ.

**Tạm dừng hàng chờ** *(người dùng đồng ý)*:
- Trạng thái tạm dừng lưu trong DB, nên được **nhớ qua lần tắt app hay khởi động lại máy**. Có hai lý do: `tay` (người dùng bấm hoặc gọi `queue pause`) và `edge` (mục dưới).
- Tạm dừng thì worker dừng **ngay**: chương đang làm về `cho`, phần đã đọc còn trong cache, job đang chạy thành `tam-dung`, worker nhả khoá. Worker đang chạy ở tiến trình khác nhận ra cờ tạm dừng trong vòng vài giây.
- Hàng chờ chỉ chạy tiếp khi người dùng bấm **Tiếp tục** hoặc gọi `n2a queue resume`. Job `tam-dung` chạy tiếp trước các job khác.

**Khi edge bị chặn** (quyết định của người dùng; cách đếm *người dùng đồng ý*):
- Đếm số **đoạn liên tiếp thất bại vì lỗi tạm thời sau khi đã thử lại hết** (BR-03), tính xuyên qua các chương. Một đoạn thành công thì đặt lại bộ đếm.
- Bộ đếm tới 2 thì **dừng toàn bộ hàng chờ** ngay, lý do `edge`, như tạm dừng ở trên. Chương đang làm về `cho`, không thành `loi`.
- Lỗi cố định (ví dụ sai mã giọng) chỉ làm chương đó thành `loi`, không tính vào bộ đếm.

**Ctrl+C** ở CLI: dừng sạch, chương đang làm về `cho`, job giữ đầu hàng chờ, nhả khoá, mã thoát 130. Không đặt cờ tạm dừng.

**`n2a run`** chạy các job đang chờ, gồm cả job tự động, cho tới khi hàng chờ rỗng. Job được thêm trong lúc chạy (ví dụ crawler thêm chương từ terminal khác) cũng được làm trong cùng lượt. Hàng chờ đang tạm dừng thì `run` không làm gì, mã thoát 0, kết quả có `"paused": true` và lý do *(quyết định của Claude)*.

### 3.8 Thao tác trên chương, truyện và file trong `out/`

**Chống trùng** (roadmap 5.6): `chapter add` có `--source-url` trùng một chương trong cùng truyện thì:
- nội dung giống hệt (cùng hash ở mục 3.5): không đổi nội dung, trả về id cũ với `"action": "unchanged"`;
- nội dung khác: cập nhật chương đó, trả `"action": "updated"`; nếu chương đã có video thì chuyển sang lệch.
- Có `--title` khác tiêu đề hiện tại thì tiêu đề được cập nhật theo, trong cả hai trường hợp trên *(người dùng đồng ý)*.

Không có URL thì luôn thêm mới, xếp cuối truyện. Kết quả có `"action": "added"`.

**Các thao tác khác:**
- `chapter update` có nội dung giống hệt thì không làm gì.
- `story set` đổi giọng, tốc độ hoặc nền thì các chương đã có video của truyện đó chuyển sang lệch. Kết quả trả số chương bị ảnh hưởng.
- `chapter move` đổi vị trí các chương liên quan và đổi tên file trong `out/` theo vị trí mới. Video không bị coi là lệch.
- **Xoá chương** (quyết định của người dùng; chi tiết *người dùng đồng ý*): xoá `text/<id>.txt`, cặp `.mp4/.srt` và cache `.work/<id>/`; gỡ chương khỏi mọi job (chương thành `bo-qua`); dồn vị trí các chương phía sau lên một bậc, kèm đổi tên file. Chương đang được làm thì worker huỷ phần việc của chương đó trước. Xoá hẳn, không có thùng rác. CLI cần `--yes`.
- **Xoá truyện**: xoá cả thư mục `<slug>/` và mọi dữ liệu trong DB của truyện (chương, mục trong job, vị trí nghe ở 3b). Job chỉ chứa chương của truyện đó thì bị huỷ rồi xoá; job có chương của truyện khác thì chỉ gỡ các chương của truyện này. CLI cần `--yes`. Kết quả trả số video đã xoá.
- Các thao tác thêm, sửa, đổi thứ tự, xoá và tạo job **không cần khoá worker**, và chạy được khi worker đang chạy.

**Đổi tên và xoá file trong `out/`** *(người dùng đồng ý)*. Trên Windows, file đang mở (ví dụ trong VLC) có thể không đổi tên hay xoá được. Quy tắc:
- **DB là nguồn sự thật.** Thao tác cập nhật vị trí, tiêu đề và tên file mong muốn trong một giao dịch, rồi mới đụng tới file.
- Đổi tên nhiều file làm theo **hai bước** (đổi sang tên tạm, rồi sang tên đích), để không đụng tên của nhau.
- File nào đổi tên không được thì chương được đánh dấu **chờ đổi tên**. File nào xoá không được thì ghi vào `pending_deletes`. Thao tác vẫn thành công, kèm cảnh báo trong `warnings`.
- Việc đổi tên và xoá còn treo được thử lại khi worker bắt đầu một lượt chạy, khi app mở, và sau mỗi thao tác có đụng tới `out/` của truyện đó.
- Tiến trình chết giữa lúc chuyển video vào `out/` và lúc cập nhật DB thì chương vẫn ở `dang-lam`, được trả về `cho` theo quy tắc khoá, và lần sau làm lại từ cache rồi ghi đè. File thừa có thể còn lại trong `out/`; n2a **không** tự xoá file không có trong DB.

**Dọn cache** *(người dùng đồng ý)*: chương bị lỗi hoặc job bị huỷ vẫn để lại cache trong `.work/`. `n2a cache clean` xoá cache của mọi chương không nằm trong job chưa xong nào, và báo dung lượng đã giải phóng.

### 3.9 Lệnh CLI

Tên do người xây dựng chốt; dưới đây là đề xuất *(người dùng đồng ý)*:

```
n2a library init <thư mục>
n2a defaults show | set [--voice V] [--rate R]
n2a settings set --auto-job on|off

n2a story add --name <tên> [--slug S] [--source-url URL] [--thumbnail FILE] [--background FILE]
              [--voice V] [--rate R]                                            → slug
n2a story list | show <slug>
n2a story set <slug> [--name] [--source-url] [--thumbnail FILE] [--background FILE | --background-from-thumbnail]
              [--voice V | --voice default] [--rate R | --rate default]
n2a story delete <slug> --yes

n2a chapter add <slug> [FILE | -] [--title T] [--source-url URL]                → id
n2a chapter show <id> [--text]
n2a chapter update <id> [FILE | -]
n2a chapter set <id> --title T
n2a chapter move <id> --to <vị trí>
n2a chapter delete <id> --yes

n2a status [<slug>] [--outdated]

n2a job create --story <slug> [--chapters <id,…>]   # chọn chương trong một truyện (mặc định: mọi chương)
n2a job create --missing [--story <slug>]           # chương chưa có video, một truyện hoặc cả thư viện
n2a job list | show <id>
n2a job retry <id> [--chapter <id>]
n2a job retry-failed <id>                           # tạo job mới từ các chương lỗi
n2a job cancel <id> | top <id> | delete <id>
n2a queue pause | resume
n2a run                                             # chạy các job đang chờ tới khi hết

n2a cache clean
n2a convert …                                       # như giai đoạn 1b, không qua thư viện
n2a voices …
```

- Mọi lệnh nhận `--json`. Ở chế độ này stdout chỉ có **một** đối tượng JSON (hoặc một dòng JSON mỗi sự kiện với `run`), còn tiến độ và lỗi dành cho người đọc đi ra stderr. Định dạng JSON được mô tả trong `docs/` và được coi là hợp đồng với crawler.
- **Khi có lỗi**, ở chế độ `--json` stdout vẫn có đúng một đối tượng, ví dụ `{"error":{"code":"NotFound","message":"…"}}` *(người dùng đồng ý)*. Với `run`, đây là dòng cuối.
- **Mã thoát:** 0 thành công; 1 lỗi xử lý; 2 lỗi đầu vào hoặc môi trường (gồm id/slug không tồn tại, thư viện mới hơn chương trình); **3 bận**; 130 bị ngắt.
- **Mã thoát của `run`** *(người dùng đồng ý)*: 0 khi mọi chương được làm trong lượt đều thành công (hoặc không có gì để làm, hoặc hàng chờ đang tạm dừng từ trước); **1** khi có chương lỗi, hoặc hàng chờ bị dừng vì edge trong lượt; 3 khi worker khác đang chạy; 130 khi bị ngắt.

### 3.10 Phân phối

- Vẫn là gói zip CLI cho Windows như giai đoạn 1a, đặt `n2a.cmd` vào `PATH` bằng tay. Bộ cài ở giai đoạn 3c.
- Gói zip kèm `ffmpeg.exe`/`ffprobe.exe` và file font vẽ thumbnail.
- **Tìm ffmpeg** *(người dùng đồng ý)*: biến môi trường `N2A_FFMPEG` → bản đi kèm (theo vị trí của bundle) → `PATH`. Bộ cài ở giai đoạn 3c dùng cùng thứ tự.

## 4. Điều kiện hoàn thành

Test tự động (provider `fake`, thư viện trong thư mục tạm) và kiểm tra trên máy Windows của người dùng:

1. `story add` (không có ảnh) rồi 3 lần `chapter add` (một lần từ stdin), sau đó `run`, cho ra đủ 3 cặp `out/0000k - <tiêu đề>.mp4/.srt` nhờ job tự động. `status --json` báo cả 3 chương có video. Truyện có thumbnail tự tạo chứa tên truyện, và video dùng nền là bản sao của thumbnail đó.
2. `chapter update` một chương với nội dung khác thì `status` báo chương đó lệch, lý do `noi-dung`. Chạy `run` không làm lại chương đó (không vào job tự động). `job create --story <slug> --chapters <id>` rồi `run` thì **chỉ** chương đó được tạo lại, hết lệch.
3. `story set --voice` khác thì cả 3 chương báo lệch, lý do `giong-toc-do`. Đổi `defaults set --voice` thì chương của mọi truyện đang kế thừa báo lệch, truyện có giọng riêng thì không. Đổi `--thumbnail` của truyện đã có video thì không lệch; `--background` khác thì lệch, lý do `nen`.
4. `chapter add` lại với cùng `--source-url` và cùng nội dung trả `unchanged`, không thêm chương. Khác nội dung thì trả `updated`, vẫn là 3 chương. Nội dung chỉ khác BOM hoặc `\r\n`/`\n` thì vẫn là `unchanged`.
5. `chapter move` chương 3 lên vị trí 1 thì tên file trong `out/` đổi theo, không chương nào bị lệch, không chạy lại gì. `chapter set --title` chỉ đổi tên file, không lệch.
6. Test đổi tên bị chặn: giả lập file trong `out/` không đổi tên được thì thao tác vẫn thành công kèm cảnh báo, chương ở trạng thái chờ đổi tên, và lần thao tác sau (khi file đã nhả) thì tên được sửa đúng.
7. `chapter delete` chương giữa thì file của nó và cache biến mất, các chương sau được dồn vị trí và đổi tên file, chương bị gỡ khỏi job. `story delete` xoá thư mục truyện và dữ liệu trong DB.
8. Job: chương đã nằm trong job chưa xong thì bị bỏ qua khi tạo job khác. Một chương lỗi (lỗi cố định giả lập) thì job chạy tiếp và kết thúc `xong-co-loi`. `job retry` chỉ làm lại chương lỗi. `job retry-failed` tạo job mới đúng các chương lỗi. `job top` đổi thứ tự chạy. `job cancel` dừng ngay và giữ cache.
9. Fake giả lập 2 đoạn liên tiếp thất bại vì lỗi tạm thời: hàng chờ dừng với lý do `edge`, `run` thoát mã 1, chương đang làm về `cho` (không thành `loi`). Chạy `run` lại thì không làm gì cho tới khi `queue resume`. Sau `resume`, chương tiếp tục từ cache.
10. Hai tiến trình `run` chạy cùng lúc: tiến trình sau thoát với mã 3. Giết tiến trình đầu bằng kill thì `run` mới lấy được khoá **ngay** (pid đã chết), chương dở trở về `cho`, và làm tiếp từ cache. Test riêng cho trường hợp khoá còn sống nhưng quá 60 giây không gia hạn, và cho trường hợp worker cũ mất khoá thì không ghi kết quả.
11. Ngắt `run` bằng Ctrl+C giữa một chương (trên Windows), chạy lại thì chương đó tiếp tục từ cache.
12. Trong khi `run` đang chạy, `chapter add` từ một terminal khác vẫn thành công, và chương mới được làm trong cùng lượt `run`.
13. Tên truyện hoặc tiêu đề có ký tự cấm, tên dành riêng hoặc rất dài thì tạo ra tên file hợp lệ trên Windows; tên truyện không có chữ Latin cho slug `truyen` (test chạy trên CI Windows).
14. Mở thư viện có `user_version` lớn hơn bản đang chạy thì từ chối, mã thoát 2, DB không bị ghi.
15. Mọi lỗi ở chế độ `--json` cho ra đúng một đối tượng `{"error": …}` trên stdout. Tài liệu `--json` và mã thoát đã có trong `docs/`.
16. Test ranh giới có hai luật mới (mục 3.0) và đã được thử là bắt được lỗi: tạm import `core/library` từ `core/pipeline`, và tạm import package SQLite ngoài `core/library/store`. Cả hai lần test đều đỏ.
17. CLI không chứa quy tắc nghiệp vụ: mọi lệnh thư viện chỉ gọi một thao tác của `core/library`. Test của các thao tác chạy thẳng trên lõi, không qua CLI.

## 5. Rủi ro

- **Tiếng Việt trong tham số dòng lệnh qua `n2a.cmd`**: file `.cmd` chạy trong `cmd.exe` có thể làm hỏng ký tự Unicode trong `%*`, tuỳ code page. Crawler nên truyền văn bản qua stdin hoặc file (đọc dạng byte UTF-8, không phụ thuộc code page). `--title` và `--name` có dấu phải được test qua `n2a.cmd` trên CI Windows. Nếu hỏng thì cần cách gọi khác (giai đoạn 3c dùng launcher `.exe`, hoặc nhận tham số qua file).
- **stdout trên Windows** phải là UTF-8 khi có `--json`. Ghi bytes UTF-8, không phụ thuộc code page của console.
- **Font cho thumbnail tự tạo**: `drawtext` của ffmpeg trên Windows cần đường dẫn font viết đúng cách (dấu `:` của ổ đĩa phải được escape). Test trên CI Windows.
- **Đường dẫn dài**: thư mục thư viện nằm sâu cộng slug 40 ký tự và tiêu đề 80 ký tự vẫn có thể vượt 260 ký tự. Người xây dựng kiểm tra trên CI Windows và báo lỗi rõ ràng nếu vượt.

## 6. Để lại cho người xây dựng

Schema chính xác, thư viện SQLite (theo tiêu chí ở 3.4), tên lệnh và cờ, định dạng JSON, tần suất cập nhật tiến độ, font và bố cục chữ của thumbnail tự tạo, dạng lưu tốc độ.
