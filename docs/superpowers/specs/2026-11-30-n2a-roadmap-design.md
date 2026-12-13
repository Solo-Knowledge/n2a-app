# n2a — Roadmap dài hạn: app desktop đọc tiểu thuyết

Ngày: 2026-11-30 · **Cập nhật 2026-12-13:** bỏ CLI và crawler, thêm tab Discover, mỗi chương chỉ ra audio, video ghép thành bước riêng. Chi tiết và lý do ở [định hướng mới 2026-12-13](2026-12-13-dinh-huong-moi-design.md); các chỗ bị thay thế trong tài liệu này được đánh dấu **[2026-12-13]**.
Liên quan: [Spec MVP](2026-11-30-n2a-mvp-design.md) · [Nghiệp vụ](../../nghiep-vu.md) · [Thiết kế hệ thống](../../thiet-ke-he-thong.md)

Ký hiệu: phần không ghi chú là **quyết định của người dùng**; phần ghi *(quyết định của Claude)* là đề xuất người dùng chưa chốt riêng, người xây dựng có thể điều chỉnh nếu có lý do.

## 1. Mục đích

Người dùng nghe tiểu thuyết tiếng Việt **ở nền trên PC Windows**, thay cho việc đọc. n2a hiện là CLI Python biến một file `.txt` thành một file `.mp3`. Về lâu dài, n2a trở thành **một app desktop cá nhân** quản lý một thư viện tiểu thuyết: người dùng chọn trước vài bộ truyện, chương mới được đưa vào thư viện (bằng tay, sau này bằng crawler), app rà xem chương nào chưa có video và chuyển thể lần lượt thành **video đọc truyện** (audio + ảnh tĩnh/GIF lặp + phụ đề) để nghe.

**[2026-12-13]** Truyện được tìm và lưu từ **tab Discover** (các nguồn truyện, mỗi website một provider) thay cho crawler; mỗi chương thành **audio** (`.mp3` + `.srt`); **video** là bước riêng ghép một khoảng chương với video nguồn và âm thanh nền. Xem mục tiêu cập nhật bên dưới.

Sản phẩm chỉ phục vụ một người, trên một máy. Không chia sẻ, không phát hành.

## 2. Mục tiêu / Không làm / Phản mục tiêu

**Mục tiêu (cập nhật 2026-12-13)** — thay các mục tương ứng của danh sách gốc ngay dưới
- Không có CLI; app là cách dùng duy nhất.
- Tab Discover: đề xuất từ các nguồn truyện đang bật, tìm kiếm trên mọi nguồn, bật/tắt nguồn; lưu truyện vào thư viện, tải chương ở nền, kiểm tra chương mới, đồng bộ nội dung với nguồn. Nguồn đầu tiên: webnovel.vn, chỉ chương miễn phí.
- Mỗi chương → một `.mp3` và một `.srt` đặt cạnh. Lệch phiên bản chỉ theo văn bản, giọng, tốc độ.
- Video: chọn một khoảng chương, ghép lớp hình (danh sách video nguồn, lặp), lớp âm thanh nền (danh sách, lặp), giọng đọc; chỉnh âm lượng từng lớp; một `.mp4` có mốc chương + một `.srt` nối liền.
- Xem/nghe bằng trình phát ngoài (không có trình phát trong app).

**Mục tiêu (gốc 2026-11-30)**
- App desktop chạy native trên Windows, cài bằng bộ cài.
- Thư viện nhiều truyện, nhiều chương; thấy được trạng thái từng chương (có chữ, đang xử lý, đã có video, lỗi).
- ~~Mỗi chương → một video `.mp4` (audio + ảnh bìa tĩnh hoặc GIF lặp) và một phụ đề `.srt` đặt cạnh.~~ **[2026-12-13]** thay bằng audio theo chương + video ghép.
- Tự rà chương còn thiếu video và chuyển thể lần lượt; chương bị sửa nội dung sau khi đã có video thì **hiện cảnh báo lệch phiên bản** để người dùng quyết định tạo lại.
- ~~Có CLI chạy trong terminal Windows để thêm truyện/chương và chạy chuyển thể, để crawler (dự án riêng, làm sau) gọi vào.~~ **[2026-12-13]** bỏ CLI và crawler; thay bằng tab Discover.
- ~~Nghe được ngay trong app, tự sang chương kế, nhớ chỗ nghe dở.~~ (đã bỏ cùng trình phát 3b) File kết quả mở bằng VLC/mpv.

**Không làm**
- Upload YouTube, phát hành, chia sẻ.
- Bản website, đưa lên host, đăng nhập, giao diện điện thoại.
- Bản cho macOS/Linux (code lõi trung lập nền tảng là được, không phải build/test cho các nền tảng đó ngoài việc chạy test trong CI Linux).
- ~~Crawler trong repo này. Crawler là dự án riêng, chỉ dùng CLI của n2a.~~ **[2026-12-13]** Không làm crawler quét cả website hay tự nạp truyện người dùng chưa chọn. Không đăng nhập nguồn, không đọc chương khoá, không vượt chặn (bản đầu).
- Provider TTS dự phòng (người dùng tự tìm sau). Chỉ giữ interface để thay được.
- Hình ảnh cầu kỳ: video nền, hiệu ứng, phụ đề vẽ cứng vào hình.
- Mỗi nhân vật một giọng, nhạc nền, chuẩn hoá tiếng Việt chuyên sâu (giữ như MVP).

**Phản mục tiêu** (chạy được vẫn tính là thất bại)
- **Âm thầm thiếu hoặc lặp nội dung** trong audio của một chương (giữ nguyên cam kết BR-02 của MVP). Video chỉ được đánh dấu "xong" khi audio đủ.
- **Mất công đã làm**: lỗi mạng, tắt app, tắt máy giữa chừng thì lần sau làm tiếp, không đọc lại từ đầu.
- Phụ đề lệch thời gian so với giọng đọc đến mức không dùng được.
- Thư viện chỉ đọc được qua app: file video/phụ đề phải nằm trong thư mục có tên dễ hiểu.
- ~~Crawler phải ghi thẳng vào database hay thư mục thư viện mới tích hợp được.~~ **[2026-12-13]** thay bằng: âm thầm nhận chương thiếu nội dung (chương khoá, trang lỗi/chặn); lưu một truyện từ Discover tự sinh hàng chờ TTS hàng nghìn chương; tải dồn dập làm nguồn chặn; đồng bộ ghi đè chương sửa tay; video vài giờ mất hàng giờ để tạo.
- App chỉ chạy được trong WSL mà không chạy được trên Windows thật.

## 3. Ràng buộc

- Người dùng code trong **WSL2**, nhưng app phải **build và chạy trên Windows**.
- Repo GitHub đang **private**: runner Windows của GitHub Actions tính phút gấp đôi Linux; dự kiến vẫn trong hạn mức miễn phí.
- TTS: **edge-tts** (dịch vụ Read Aloud của Microsoft Edge, không chính thức, có thể bị chặn hoặc giới hạn). Giọng mặc định `vi-VN-HoaiMyNeural`, nam `vi-VN-NamMinhNeural`. Cần mạng.
- Tốc độ tham khảo từ MVP: chương ~16.000 ký tự → ~13 phút audio, mất ~8–9 phút với 2 lượt song song. Truyện dài sẽ tốn nhiều giờ; chấp nhận được vì chạy nền.
- Văn bản truyện có bản quyền: không commit nội dung truyện thật vào repo (như MVP).

## 4. Các hướng đã cân nhắc

### 4.1 Cách tương tác

| Hướng | Đánh giá |
|---|---|
| Chỉ CLI + trình quản lý file | Không đủ khi quản lý nhiều truyện |
| TUI trong terminal | Không phát media, không xem ảnh |
| Web chạy local / web đưa lên host | Đã cân nhắc kỹ (kể cả web + desktop dùng chung UI), **bị loại** khi người dùng bỏ nhu cầu website |
| **App desktop + CLI đi kèm** ✅ | Người dùng chọn: dùng app trên PC, CLI cho crawler và thao tác nhanh |

### 4.2 Nền tảng app desktop

| Hướng | Ưu | Nhược |
|---|---|---|
| **TypeScript + Electron** ✅ | Một ngôn ngữ cho UI và xử lý; hệ sinh thái UI mạnh nhất; Chromium phát được mp4 H.264/AAC; electron-builder có bộ cài, tự cập nhật, khay hệ thống; agent review UI/UX trong `factory/` hợp với web UI | Nặng (~150 MB, tốn RAM); phải viết lại lõi |
| C# .NET (WPF/WinUI/Avalonia) | Native Windows nhất, nhẹ, một `.exe` | UI XAML tốn công hơn; WPF/WinUI phải build trên Windows, đổi quy trình làm việc |
| Python + pywebview | Giữ lõi hiện có | PyInstaller hay bị antivirus báo nhầm; tự cập nhật, khay hệ thống phải tự làm |
| Tauri + backend Python | App nhẹ | Ba ngôn ngữ, đóng gói hai thứ; quá nặng cho app một người dùng |
| Kotlin/Java (Compose Desktop/JavaFX) | Làm được (có port edge-tts, JavaFX phát được mp4) | Không hơn C# ở độ native, không hơn web ở UI |

Người dùng chọn **TypeScript + Electron** và chấp nhận **bỏ lõi Python**. Lõi Python chỉ ~730 dòng; thứ đáng giữ là quy tắc nghiệp vụ trong `docs/nghiep-vu.md`, được mang sang nguyên vẹn.

### 4.3 Lưu trữ thư viện

| Hướng | Đánh giá |
|---|---|
| Chỉ thư mục theo quy ước | Đơn giản nhưng trạng thái, hàng đợi, vị trí nghe khó quản lý |
| Chỉ SQLite | File không mở được bằng VLC, khó sửa tay |
| Server + HTTP API | Thừa khi không có bản web |
| **Thư mục cho nội dung + SQLite cho trạng thái** ✅ | Văn bản chương và file kết quả nằm trên đĩa, đọc được bằng mắt; trạng thái chương, hàng đợi, vị trí nghe nằm trong SQLite |

### 4.4 Crawler tích hợp thế nào — **[2026-12-13] thay bằng Discover**, xem định hướng mới mục 4.1 (nguồn là module TypeScript trong lõi)

Không có web server nên crawler **gọi CLI của n2a** (quyết định của người dùng). Crawler không đụng trực tiếp vào database hay thư mục thư viện.

### 4.5 Môi trường build/test Windows

Code và test nhanh trong WSL; **CI GitHub Actions chạy test trên Linux và `windows-latest`**, build bộ cài trên Windows; người dùng tải bộ cài từ CI về cài để dùng thử. Không dựng môi trường phát triển trên Windows. Lý do cần Windows thật (CI): đường dẫn Windows, gọi `ffmpeg.exe`, module native, bộ cài, hành vi GUI, và vấn đề CLI ở 5.6.

## 5. Thiết kế

### 5.1 Kiến trúc

```
┌──────────── Electron app (n2a.exe) ────────────┐      ┌── n2a CLI (terminal) ──┐
│ Renderer: UI thư viện, chương, tiến độ, mở out │      │ crawler / người dùng   │
│        │ IPC                                    │      └──────────┬─────────────┘
│ Main / tiến trình nền: hàng đợi, worker         │                 │
└────────┬────────────────────────────────────────┘                 │
         └──────────────┬───────────────────────────────────────────┘
                        ▼
                 Lõi n2a (TypeScript, không phụ thuộc Electron)
   ingest · text (clean/paragraphs/chunker) · providers (base, edge, fake)
   · pipeline (cache, retry, độ phủ) · media (ffmpeg: ghép audio, mp4) · subtitles
                        │
                 Thư viện: thư mục + library.db (SQLite)
```

- **Lõi** là thư viện TypeScript thuần, không import Electron; app và CLI cùng dùng.
- Giữ **quy tắc ranh giới** của MVP: lõi chỉ biết interface provider; thư viện edge-tts chỉ được import trong module provider edge.
- Việc nặng (TTS, ffmpeg) **không chạy trong tiến trình renderer**. Chạy ở tiến trình nền (utility process hoặc tương đương) để UI không bị đơ. *(quyết định của Claude)*

### 5.2 Lõi chuyển thể (mang sang từ MVP)

Mọi quy tắc trong `docs/nghiep-vu.md` giữ nguyên ý nghĩa: đọc UTF-8 và bỏ BOM; dọn văn bản NFC; tách và phân loại đoạn (tiêu đề / ngắt cảnh / đoạn văn), nối dòng bị ngắt giữa câu; cắt chunk theo `max_chunk_chars` của provider (câu → `, ; :` → khoảng trắng → cắt cứng), thêm dấu chấm cuối; khoảng lặng 0,6 s / 1,5 s; cache theo chunk với khoá gồm nội dung, provider, giọng, tốc độ; thử lại tối đa 4 lần với lỗi tạm thời, không thử lại lỗi cố định; kiểm tra audio cụt (ngắn hơn 40% ước tính, áp dụng chunk từ 20 chữ trở lên); không xuất kết quả nếu còn chunk lỗi.

Test hiện có trong `tests/` (đặc biệt bất biến "nối `content_signature` của các chunk = nối `content_signature` của các đoạn", tức không mất, không lặp chữ hay số, và bộ `ProviderContract`) được port sang TypeScript làm bộ test tương đương.

### 5.3 Phụ đề `.srt`

- Lấy mốc thời gian **theo câu** (`SentenceBoundary`) từ edge-tts cho mỗi chunk; cộng dồn với thời lượng thực đo của các chunk trước và các khoảng lặng chèn vào khi ghép, để ra mốc thời gian trong cả chương.
- Mốc thời gian của chunk được **lưu trong cache cùng với audio**, để chạy tiếp không mất phụ đề.
- Provider không cung cấp mốc thời gian (provider khác sau này) thì chia thời lượng chunk theo tỉ lệ số ký tự của từng câu. *(quyết định của Claude)*
- Một câu quá dài cho một dòng phụ đề thì người xây dựng tự tách cho dễ đọc.

### 5.4 Video `.mp4` — **[2026-12-13]** chương chỉ ra `.mp3` + `.srt`; nền video của truyện bỏ; video là bước ghép riêng ([định hướng mới 2026-12-13](2026-12-13-dinh-huong-moi-design.md), mục 5.2–5.3)

- Hình: **nền video** của truyện (ảnh tĩnh hoặc GIF lặp suốt video), tách riêng với **thumbnail** hiện trong app. Truyện không có nền riêng thì nền là bản sao của thumbnail lúc tạo truyện; truyện không có thumbnail thì n2a tự tạo thumbnail nền trắng, tên truyện màu đen. Chi tiết ở [giai đoạn 2](2026-11-30-n2a-phase-2-design.md), mục 3.3.
- 720p, 1–5 hình/giây, H.264; audio AAC. Mục tiêu: tạo nhanh, file nhỏ. *(quyết định của Claude)*
- **Không giữ file mp3 riêng**: mp4 đã chứa audio. *(quyết định của Claude)*
- Ghi ra file tạm rồi mới đổi tên, để không bao giờ có file `.mp4` dở dang mang tên thật.

### 5.5 Thư viện

Thư mục gốc do người dùng chọn, trên ổ Windows. Bố cục đề xuất *(quyết định của Claude)*:

```
<thư mục thư viện>/
  library.db
  <slug-truyện>/
    thumbnail.jpg|png|gif     # ảnh hiện trong app
    background.jpg|png|gif    # nền trong video
    text/<id-chương>.txt …     # văn bản chương, đặt tên theo id cố định
    out/00001 - <tiêu đề>.mp4  # tiền tố = vị trí hiện tại trong truyện
        00001 - <tiêu đề>.srt
  .work/                       # cache chunk, file tạm
```

**Chương được nhận diện thế nào** (quyết định của người dùng):
- **Upload một file `.txt` vào một truyện = thêm một chương mới**, xếp cuối danh sách. App tự cấp id cố định cho chương; người dùng không nhập số chương.
- Người dùng **đổi thứ tự** chương được (kéo thả trong app). Thứ tự là một trường riêng, không phải id.
- Người dùng **sửa nội dung** một chương có sẵn được (upload lại file cho chương đó, hoặc sửa trong app).
- **Lệch phiên bản**: khi hash văn bản hiện tại (tính trên bản gốc) khác hash đã dùng để tạo video, chương hiện cảnh báo "video cũ hơn nội dung" kèm nút tạo lại. **Không tự động tạo lại**; người dùng quyết định.
- Người dùng **xoá** được chương và truyện. Quản lý truyện và chương có đủ thêm, xem, sửa, xoá.
- **Đổi thứ tự không làm video lỗi thời**: lời đọc tiêu đề lấy từ chính văn bản chương, không lấy từ vị trí. Khi đổi thứ tự, app chỉ đổi tên file trong `out/` theo vị trí mới và đổi thứ tự phát; không cảnh báo, không tạo lại. *(quyết định của Claude, người dùng đồng ý)*
- Đổi giọng/tốc độ của truyện (hoặc của bộ thiết lập mặc định mà truyện kế thừa), hay đổi nền video, cũng làm video cũ lệch: hiện cùng kiểu cảnh báo cho các chương bị ảnh hưởng, người dùng chọn tạo lại. Đổi thumbnail thì không lệch.
- Văn bản chương chỉ thay đổi qua app hoặc CLI. Sửa tay file trong `text/` không được phát hiện. *(quyết định của Claude)*

Các điểm khác:
- Tên file phải an toàn trên Windows: bỏ ký tự cấm `<>:"/\|?*`, tránh tên dành riêng (`CON`, `AUX`…), giữ đường dẫn ngắn, chuẩn hoá NFC.
- `library.db` lưu: thiết lập mặc định, truyện (tên, nguồn, thumbnail, nền, giọng, tốc độ), chương (id, vị trí, tiêu đề, URL nguồn nếu có, hash văn bản, hash văn bản và thiết lập đã dùng để tạo video), job. (Vị trí nghe của 3b đã bị xoá cùng trình phát.)
- **Job**: mỗi job là một danh sách chương cố định cần chuyển thể, tạo bằng cách chọn chương trong một truyện hoặc chọn các chương chưa có video. Chương mới được đưa vào một job tự động (tắt được). Chương lệch phiên bản chỉ được làm lại khi người dùng tạo job chứa nó. Chi tiết ở [giai đoạn 2](2026-11-30-n2a-phase-2-design.md), mục 3.6.
- **Chỉ một worker chuyển thể tại một thời điểm** trên toàn thư viện, dù được gọi từ app hay CLI, vì edge-tts dễ bị chặn. Lần chạy thứ hai phải nhận ra đã có worker và không chạy song song. Cơ chế khoá do người xây dựng chọn. *(Quyết định của Claude:)* khi app đang giữ worker mà CLI được gọi chạy chuyển thể, CLI thoát ngay với một **mã thoát "bận" riêng** (khác 0/1/2/130) và thông báo rõ; app đang mở **tự phát hiện chương mới** do CLI thêm vào (ví dụ kiểm tra database định kỳ) và xếp hàng chúng.
- Mọi tiến trình mở `library.db` đều chạy phía Windows. Không hỗ trợ truy cập thư viện từ tiến trình Linux trong WSL (SQLite và khoá file không đáng tin qua ổ `/mnt/c`). *(quyết định của Claude)*
- App và CLI có thể cùng mở `library.db`: phải chịu được truy cập đồng thời (ví dụ chế độ WAL, giao dịch ngắn).
- Ưu tiên thư viện SQLite **không phải module native** (bản WASM hoặc `node:sqlite` của Node, nếu Electron đang dùng có hỗ trợ ổn định) để tránh build lại cho Windows và cho phiên bản Electron. *(quyết định của Claude)*

### 5.6 CLI (cửa vào cho crawler) — **[2026-12-13] bỏ hẳn**, xem [định hướng mới 2026-12-13](2026-12-13-dinh-huong-moi-design.md) mục 5.1. Phần dưới chỉ còn giá trị lịch sử.

- Trên Windows, `.exe` của Electron là app GUI nên **không in ra terminal được**. CLI phải là một file chạy riêng, dùng chung lõi, được bộ cài thêm vào `PATH`. Đã chốt (giai đoạn 3c, mục 3.2): một launcher console nhỏ `bin\n2a.exe` gọi Node bên trong Electron (`ELECTRON_RUN_AS_NODE`). Gói zip chạy thử ở giai đoạn 1a–2 dùng `n2a.cmd`.
- Các lệnh tối thiểu (tên chính xác do người xây dựng chốt):
  - thêm truyện: tên, URL nguồn, ảnh bìa, giọng, tốc độ → trả về id/slug;
  - thêm chương: truyện, văn bản (từ file hoặc stdin), tiêu đề (không bắt buộc), URL nguồn (không bắt buộc) → chương mới **xếp cuối**, giống upload trong app; trả về id chương;
  - cập nhật nội dung, tiêu đề, thứ tự một chương theo id; xoá chương, xoá truyện;
  - xem trạng thái thư viện/truyện (gồm chương lệch phiên bản);
  - tạo job và chạy các job đang chờ (không cần mở app); tạo lại các chương lệch phiên bản bằng cách tạo job chứa chúng;
  - chuyển nhanh một file `.txt` thành video không qua thư viện (tương đương `n2a convert` cũ).
- **Chống trùng cho crawler** *(quyết định của Claude, người dùng đồng ý)*: nếu lệnh thêm chương có URL nguồn và truyện đã có chương cùng URL thì **cập nhật chương đó** thay vì thêm mới. Nội dung giống hệt → không làm gì; nội dung khác → cập nhật và chương hiện cảnh báo lệch phiên bản. Không có URL nguồn → luôn thêm chương mới.
- CLI là cửa vào cho các tiến trình **phía Windows**. Nếu crawler chạy trong WSL, nó gọi `n2a.exe` (launcher của giai đoạn 3c) qua interop của WSL (tiến trình vẫn chạy phía Windows), truyền văn bản qua stdin hoặc đường dẫn Windows. *(quyết định của Claude)*
- Có chế độ đầu ra máy đọc được (`--json`) và mã thoát ổn định (giữ tinh thần MVP: 0 thành công, 1 lỗi xử lý, 2 lỗi đầu vào/môi trường, 130 bị ngắt).
- **Lọc rác theo từng website** ("truyện được đăng tại…", quảng cáo) là việc của crawler; n2a chỉ làm phần dọn văn bản chung. *(quyết định của Claude)*

### 5.7 App (UI)

- **[2026-12-13]** Tab **Discover** (đề xuất, tìm kiếm, chi tiết truyện, lưu vào thư viện); màn hình truyện thêm khu nguồn (kiểm tra chương mới, đồng bộ), chọn khoảng chương để tạo audio, hộp **Tạo video** và danh sách video đã tạo; Cài đặt thêm bật/tắt nguồn; kho video nguồn và âm thanh nền. Chi tiết ở định hướng mới mục 5.3–5.4.
- Màn hình thư viện: danh sách truyện, số chương đã có video / tổng.
- Màn hình job: danh sách job, chương trong từng job, chạy lại, huỷ.
- Màn hình truyện: thumbnail, giọng, tốc độ; danh sách chương với trạng thái, tiến độ chương đang xử lý (`đoạn i/N`), lỗi và nút thử lại, **cảnh báo lệch phiên bản và nút tạo lại**; upload file `.txt` để thêm chương (chọn hoặc kéo thả, nhiều file một lúc thì xếp theo thứ tự tên file *(quyết định của Claude)*); kéo thả để đổi thứ tự chương; sửa/upload lại nội dung một chương; xoá chương; thêm, sửa, xoá truyện.
- ~~Trình phát~~ (đã bỏ, xem [spec bỏ trình phát](2026-12-01-bo-trinh-phat-design.md)): màn hình truyện có nút mở thư mục video của truyện; nghe bằng trình phát ngoài.
- Giao diện: phong cách A "Đêm đọc truyện", xem [spec giao diện](2026-12-01-giao-dien-phong-cach-a-design.md).
- Hàng đợi chạy nền khi app mở; có thể thu nhỏ xuống khay hệ thống. Tự bật cùng Windows: không bắt buộc. *(quyết định của Claude)*

### 5.8 Repo và CI

- Trước khi bắt đầu, tạo nhánh **`backup`** từ `main` để giữ bản Python làm tham chiếu. Sau khi lõi TypeScript đạt tương đương (cuối giai đoạn 1a), xoá code Python khỏi `main`.
- Làm tiếp trong repo này. Cập nhật `AGENTS.md`, `factory/checks.sh`, README và hai tài liệu trong `docs/` theo stack mới khi tới giai đoạn tương ứng.
- CI: test trên Linux và `windows-latest` mỗi lần push/PR; build bộ cài Windows và lưu thành artifact tải về được. Test có mạng (edge-tts thật) tách riêng như MVP, không nằm trong checks bắt buộc.
- `ffmpeg.exe`/`ffprobe.exe` được đóng gói kèm app; người dùng không phải tự cài.
- Bộ cài **không ký số** (chấp nhận cảnh báo SmartScreen) và **không có tự cập nhật**: bản mới thì tải bộ cài từ artifact CI về cài lại. *(quyết định của Claude)*
- Cổng merge (dù làm thủ công hay qua software factory) phải chờ CI Windows xanh, không chỉ `factory/checks.sh` trên Linux. *(quyết định của Claude)*

## 6. Các giai đoạn

Mỗi giai đoạn có spec riêng; spec giai đoạn là nguồn chính về phạm vi và điều kiện hoàn thành.

| # | Spec | Mục tiêu |
|---|---|---|
| 0 | [Khung dự án và CI](2026-11-30-n2a-phase-0-design.md) | Có chỗ viết TypeScript và kiểm chứng trên Windows thật ngay từ đầu |
| 1a | [Lõi TypeScript tương đương MVP](2026-11-30-n2a-phase-1a-design.md) | Lõi mới làm đúng những gì bản Python làm, chạy được trên Windows; xoá Python |
| 1b | [Phụ đề `.srt` và video `.mp4`](2026-11-30-n2a-phase-1b-design.md) | Đầu ra là video đọc truyện thay cho mp3 |
| 2 | [Thư viện, job, CLI cho crawler](2026-11-30-n2a-phase-2-design.md) | Quản lý nhiều truyện, nhiều chương hoàn toàn bằng CLI |
| 3a | [App: quản lý thư viện](2026-11-30-n2a-phase-3a-design.md) | Làm bằng app mọi việc CLI giai đoạn 2 làm được |
| 3b | [App: trình phát](2026-11-30-n2a-phase-3b-design.md) — **đã bỏ**, xem [2026-12-01-bo-trinh-phat-design.md](2026-12-01-bo-trinh-phat-design.md) | Thay bằng nút mở thư mục video; nghe bằng trình phát ngoài |
| 3c | [Bộ cài và dùng hằng ngày](2026-11-30-n2a-phase-3c-design.md) | Cài như app Windows bình thường, CLI trong `PATH`, khay hệ thống |
| ~~4~~ | ~~Crawler (dự án riêng, ngoài repo này)~~ | **[2026-12-13]** bỏ; xem các giai đoạn mới bên dưới |
| Sau | Provider TTS dự phòng: đã làm Azure, Google, OpenAI ([2026-12-01-nhieu-provider-tts-design.md](2026-12-01-nhieu-provider-tts-design.md)), rồi **thay bằng provider custom tương thích OpenAI (TTS và tạo ảnh)** ([2026-12-03-provider-custom-design.md](2026-12-03-provider-custom-design.md)); còn FPT.AI, Vbee, ElevenLabs…; các cải tiến khác khi có nhu cầu | — |

**Các giai đoạn mới (2026-12-13)** — chi tiết, phụ thuộc và lý do thứ tự ở [định hướng mới 2026-12-13](2026-12-13-dinh-huong-moi-design.md) mục 7:

| # | Giai đoạn | Mục tiêu |
|---|---|---|
| 4 | Bỏ CLI | Xoá CLI, launcher, `PATH`, gói zip; e2e/smoke/CI/README không còn dựa vào CLI |
| 3c' | Đóng 3c (rút gọn) | Áp dụng workflow làm tay, artifact bộ cài, kiểm điều kiện 1, 2, 5–8 trên Windows thật |
| 5 | Audio theo chương | `.mp3` + `.srt`, bỏ nền video của chương, job theo khoảng chương (không chuyển thư viện cũ) |
| 6 | Discover + nguồn webnovel.vn | Tab Discover, lưu truyện, tải chương, kiểm tra chương mới, đồng bộ |
| 7 | Video ghép | Kho tài nguyên, chuẩn hoá, hộp Tạo video, mốc chương, srt nối liền |

Giai đoạn 1 đi trước giao diện để có kết quả nghe được sớm và để lõi được kiểm chứng trên Windows trước khi đắp UI. Giai đoạn 1 và 3 được tách nhỏ để rủi ro lớn (bản port edge-tts trên Windows; đóng gói) lộ ra sớm và mỗi phần đủ nhỏ để lập kế hoạch riêng.

## 7. Để lại cho người xây dựng

- Chọn bản port edge-tts TypeScript (`msedge-tts`, `edge-tts-universal`, `@andresaya/edge-tts`, `@twn39/edgetts-js`…). Tiêu chí: còn bảo trì, đã theo cơ chế xác thực mới (Sec-MS-GEC), có `SentenceBoundary`, chạy trong Node/Electron. Giấy phép GPL/AGPL chấp nhận được vì dùng cá nhân. Kiểm tra lại thực tế trước khi chọn, và bọc trong provider để thay được.
- Chọn framework UI (React/Svelte…), công cụ build (Vite/electron-vite…), thư viện test, thư viện SQLite theo tiêu chí ở 5.5.
- Cách đóng gói CLI trên Windows (5.6), cơ chế khoá một worker (5.5), cấu trúc thư mục mã nguồn.
- `max_chunk_chars` của edge (MVP dùng 1000), thông số ffmpeg cụ thể, cách tách dòng phụ đề.
- Tên và cú pháp chính xác của các lệnh CLI, schema `library.db`.
- Mỗi giai đoạn được lập kế hoạch chi tiết riêng trước khi làm.
