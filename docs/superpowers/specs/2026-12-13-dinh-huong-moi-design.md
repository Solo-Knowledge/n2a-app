# n2a — Định hướng mới: bỏ CLI, Discover, audio theo chương, video ghép

Ngày: 2026-12-13
Liên quan: [Roadmap](2026-11-30-n2a-roadmap-design.md) (đã cập nhật theo tài liệu này) · [Review tổng hợp 2026-12-04](../../reviews/2026-12-04-review-tong-hop.md)

**Phạm vi tài liệu.** Đây là tài liệu định hướng: chốt mục tiêu, các hướng đã chọn và thứ tự giai đoạn. Mỗi giai đoạn ở mục 7 vẫn có spec và kế hoạch riêng; spec giai đoạn được phép chỉnh các *(quyết định của Claude)* ở đây nếu có lý do, và ghi lại lý do.

Ký hiệu như roadmap: phần không ghi chú là **quyết định của người dùng**; phần ghi *(quyết định của Claude)* là đề xuất người dùng đã đồng ý ở mức tổng thể nhưng chưa chốt riêng, người xây dựng có thể điều chỉnh nếu có lý do.

## 1. Vì sao đổi

Roadmap cũ đặt CLI làm cửa vào cho một crawler (dự án riêng) để chương mới tự vào thư viện. Hai vấn đề:

- CLI làm tăng độ phức tạp triển khai và kiểm thử: hợp đồng `--json`, mã thoát, launcher Go, `PATH`, gói zip, phối hợp khoá giữa app và CLI, các điều kiện 3/4/4b của giai đoạn 3c.
- Người dùng chỉ theo dõi **vài bộ truyện nổi bật**, không cần crawl cả một website. Một crawler theo đúng thiết kế sẽ quét toàn bộ và nạp vào app, làm thư viện quá tải, vượt ngoài nhu cầu.

Đồng thời người dùng muốn tách **audio** (sản phẩm của từng chương) khỏi **video** (một sản phẩm riêng, dài vài giờ, có hình động và âm thanh nền kiểu ASMR, để xem/nghe bằng trình phát ngoài).

## 2. Mục tiêu / Không làm / Phản mục tiêu

**Mục tiêu mới**
- **Bỏ hẳn CLI.** App là cách dùng duy nhất. Người dùng không còn nhu cầu thao tác bằng CLI.
- **Tab Discover** trong app: hiện truyện từ các **nguồn truyện** (provider nguồn, mỗi website một provider); mặc định hiện truyện đề xuất của các nguồn đang bật; tìm kiếm trên mọi nguồn đang bật; bật/tắt từng nguồn. Tìm được truyện ưng ý → lưu vào thư viện → app chuyển sang màn hình truyện đó để tạo audio/video, có tiến độ tải chương, cập nhật chương mới, đồng bộ nội dung với nguồn.
- **Mỗi chương chỉ tạo audio:** một `.mp3` và một `.srt` cùng tên.
- **Tạo video là bước riêng:** chọn một **khoảng chương** của một truyện, mỗi video dài vài giờ, ghép ba lớp: hình từ **video nguồn**, **âm thanh nền** (ví dụ tiếng mưa), **giọng đọc** các chương; chỉnh được âm lượng từng lớp. Video nguồn và âm thanh nền lặp được, và có thể dùng **nhiều** video nguồn / âm thanh nền khác nhau.
- Nguồn đầu tiên: **webnovel.vn**. Bản đầu **chỉ lấy chương miễn phí**.

**Giữ nguyên từ roadmap cũ**
- App desktop cá nhân trên Windows, một người dùng, một máy; cài bằng bộ cài, khay hệ thống.
- Không upload YouTube, không phát hành, không chia sẻ. Video và audio để người dùng tự **xem/nghe bằng trình phát ngoài** (VLC, MPC-HC…).
- Thư viện = thư mục (nội dung đọc được bằng mắt) + `library.db` (trạng thái). Một worker chuyển thể tại một thời điểm.
- Mọi quy tắc nghiệp vụ trong `docs/nghiep-vu.md` (chunk, retry, kiểm tra độ phủ, cache).

**Không làm (bổ sung)**
- Crawler quét cả website, hay tự nạp truyện người dùng chưa chọn.
- Đăng nhập tài khoản nguồn, đọc chương bị khoá, tiêu xu/mua chương. (Có thể làm sau, xem mục 7.)
- Vượt khoá, vượt chặn bot, giả mạo để lách giới hạn của nguồn.
- Nguồn truyện khai báo bằng cấu hình hay plugin nạp lúc chạy (xem mục 4.1).

**Phản mục tiêu (bổ sung)** — chạy được vẫn tính là thất bại
- **Âm thầm nhận chương thiếu nội dung:** chương bị khoá, trang lỗi, trang chặn bot hay trang đăng nhập bị lưu như văn bản chương rồi đem đi đọc.
- **Lưu một truyện từ Discover tự sinh hàng chờ TTS cho hàng nghìn chương.**
- **Tải dồn dập làm nguồn chặn** (hay tạo tải đáng kể cho nguồn).
- **Đồng bộ ghi đè chương người dùng đã sửa tay** mà không hỏi.
- Tạo một video vài giờ mất hàng giờ và chiếm máy suốt thời gian đó.

## 3. Ràng buộc

- Giữ các ràng buộc của roadmap (WSL2 để code, Windows để chạy, CI Linux + `windows-latest`, ffmpeg đi kèm, không commit nội dung truyện thật).
- **webnovel.vn** (khảo sát 2026-12-13):
  - HTML dựng sẵn ở server, không cần chạy JavaScript. Cloudflare chỉ làm cache, không bật trang thử thách.
  - Tìm kiếm: `GET https://webnovel.vn/tim-kiem/?tukhoa=…`.
  - Trang truyện `https://webnovel.vn/<slug>/` có tên, số chương, mục lục chia trang (`data-max`/`data-page`, ví dụ 182 trang cho 3.635 chương).
  - Chương: `https://webnovel.vn/<slug>/chuong-N/`.
  - Trang chủ có bảng xếp hạng và "Truyện mới ra mắt" (dùng làm đề xuất).
  - Trang có bản quyền, bán chương (Hội viên, xu). Chương bị khoá trả HTTP 200 nhưng chỉ có khung "mở khoá chương" (lớp `unlock__chapter`, `UnlockChapterClick`), không có nội dung. Ví dụ: Huyền Giám Tiên Tộc chương 1 có nội dung, chương 3000 bị khoá.
  - `robots.txt` cấm một danh sách bot AI có tên (GPTBot, ClaudeBot, CCBot…) đọc trang chương; nhóm `User-agent: *` chỉ cấm `/pub/` và `/app/`, tức cho đọc trang chương. Một user-agent tự xưng `n2a/…` nhận HTTP 200 (thử 2026-12-13).
  - **Cách n2a tự nhận diện** *(quyết định của Claude)*: user-agent trung thực `n2a/<phiên bản>`, không giả trình duyệt hay bot khác. Tôn trọng `robots.txt` của nguồn theo nhóm áp dụng cho n2a (đọc lúc chạy, cache theo ngày). Nguồn từ chối (403, trang chặn, robots cấm) thì báo rõ "nguồn từ chối n2a", **không tìm cách lách**. Tải chậm, lịch sự (mục 5.4).
  - Cấu trúc HTML có thể đổi bất cứ lúc nào: provider phải hỏng **ồn ào** (báo lỗi rõ), không hỏng âm thầm.
- **Fixture test của nguồn không được chứa nội dung truyện thật** (bản quyền): lưu HTML mẫu đã thay phần nội dung chương bằng văn bản giả, giữ nguyên cấu trúc thẻ. *(quyết định của Claude)*

## 4. Các hướng đã cân nhắc

### 4.1 Cách viết một nguồn truyện

| Hướng | Đánh giá |
|---|---|
| **A. Mỗi nguồn là một module TypeScript trong lõi** (`src/core/sources/<nguồn>.ts`) theo một giao diện chung; test trên HTML mẫu ✅ | Mã có kiểu, test được, xử lý được mục lục nhiều trang, nhận diện chương khoá, lọc rác. Thêm nguồn = viết code (người dùng nhờ Claude) và cài bản mới. Hợp với app một người dùng. |
| B. Nguồn khai báo bằng cấu hình (mẫu URL + bộ chọn CSS) trong app | Thêm nguồn không cần build, nhưng khó diễn đạt mục lục chia trang, chương khoá, lọc nội dung; thành một ngôn ngữ nhỏ tự chế, khó test, dễ hỏng âm thầm. |
| C. Plugin script nạp lúc chạy | Linh hoạt nhất, nhưng phải chạy code ngoài an toàn trong Electron; quá nặng. |

Người dùng chọn **A**.

### 4.2 Cách dựng video dài vài giờ

| Hướng | Đánh giá |
|---|---|
| **A. Chuẩn hoá video nguồn khi thêm vào kho, rồi lặp bằng chép thẳng luồng hình (không mã hoá lại)**; ffmpeg chỉ trộn và mã hoá âm thanh ✅ | Video 4 giờ chỉ mất vài phút. Thêm vào kho chậm hơn và kho tốn thêm dung lượng cho bản chuẩn hoá. |
| B. Mã hoá lại toàn bộ hình trong một lượt ffmpeg | Đơn giản hơn, nhưng video 4 giờ ở 720p–1080p có thể mất hàng giờ, chiếm máy. |

Người dùng chọn **A**.

### 4.3 Bỏ CLI và audio theo chương

Chỉ có một cách hợp lý: xoá CLI cùng mọi thứ chỉ tồn tại vì nó; audio theo chương là pipeline hiện có đổi bước cuối (mã hoá mp3 thay vì mp4).

## 5. Thiết kế

### 5.1 Bỏ CLI

Xoá:
- `src/cli/` (cả `n2a convert`, `n2a voices` và các lệnh thư viện), `scripts/build-cli.mjs`, `docs/cli-json.md`.
- Launcher Go `tools/launcher/`, phần thêm/bỏ `bin\` khỏi `PATH` trong bộ cài (`installer/path.ps1`, phần tương ứng của `installer/installer.nsh`, `electron-builder.yml`), `npm run test:launcher`.
- Gói zip Node SEA (`scripts/package-win.mjs`, `postject`), artifact `n2a-windows`.
- Các e2e chỉ kiểm CLI (`scripts/e2e/interrupt.mjs` và `ctrlc-helper.cs`; `npm run test:e2e`), các luật CLI trong `src/boundaries/`.
- Phần README/AGENTS.md nói về CLI, crawler, WSL interop.

Giữ (vẫn cần cho app):
- Khoá một worker trong `library.db`: tiến trình nền (`utilityProcess`) của app vẫn dùng.
- `Controller` theo dõi `data_version` để phát `changed`: tiến trình nền vẫn ghi DB. *(quyết định của Claude)* Phần chỉ phục vụ CLI (ví dụ thông báo khi CLI đang giữ khoá, mã thoát "bận") thì bỏ.
- Lõi `src/core` vẫn là TypeScript thuần không phụ thuộc Electron, và vẫn được test trực tiếp bằng vitest.

Thay:
- `npm run smoke` hiện chạy CLI đã build: thay bằng một smoke không qua CLI (ví dụ một script Node gọi lõi đã bundle, hoặc gộp vào e2e app). *(quyết định của Claude; cách cụ thể để lại cho người xây dựng)*
- Fuse `runAsNode` của Electron chỉ bật vì launcher: tắt đi (bớt một đường chạy code tuỳ ý). *(quyết định của Claude)*
- Kiểm thử Ctrl+C của CLI được thay bằng kiểm thử thoát/tắt sạch của app (đã có `worker-fail.mjs`, khay "Thoát").
- **Các e2e Electron hiện dựng dữ liệu và đọc trạng thái bằng CLI** (`scripts/e2e/app.mjs`, `worker-fail.mjs`, `packaged.mjs`, `lib/harness.mjs` gọi `library init`, `story add`, `chapter add`, `status`, `story show`). Phải chuyển sang một helper Node gọi thẳng `core/library` (bundle riêng cho test) hoặc thao tác qua UI, **trước** khi xoá CLI, để e2e không lúc nào mất tác dụng. *(quyết định của Claude)*

**Giai đoạn 3c sau khi bỏ CLI.** Điều kiện 3, 4, 4b bị bỏ. Các điều kiện còn lại giữ nguyên: 1 (artifact bộ cài trên CI), 2 (cài không cần admin, dùng thư viện cũ), 5 (khay, thoát sạch, khởi động lại Windows, một bản), 6 (cài đè/gỡ cài, bỏ phần "`n2a` không còn trong `PATH`"), 7 (dùng thật 3 ngày), 8 (README cho người dùng cuối, bỏ phần CLI/WSL/zip).

### 5.2 Audio theo chương

**Đầu ra.** Mỗi chương ra `out/<vị trí 5 số> - <tiêu đề>.mp3` và `.srt` cùng tên (quy tắc tên file, ghi file tạm rồi đổi tên, đổi tên theo vị trí khi đổi thứ tự giữ như hiện nay). Không còn `.mp4` theo chương.
- Pipeline giữ nguyên tới bước PCM + phụ đề; bước cuối mã hoá MP3 thay cho `encodeVideo`. Thông số MP3 (mono, bitrate, CBR/VBR) để lại cho người xây dựng; ưu tiên file nhỏ, giọng nói rõ. Kiểm `ffmpeg-static` đi kèm có bộ mã hoá MP3 (libmp3lame) trên cả Linux và Windows.
- Thời lượng chương lưu trong DB như `video_duration` hiện nay, để màn hình tạo video tính được tổng thời lượng khoảng chương.

**Trạng thái và lệch phiên bản.**
- Đổi tên khái niệm "video của chương" thành "audio của chương" trong DB, lõi và UI (cột `video_*` → `audio_*` hoặc tương đương; tên cụ thể để lại cho người xây dựng).
- Lý do lệch còn: văn bản, provider/giọng, tốc độ. **Bỏ lý do "nền"** (`bg_hash`): nền không còn nằm trong file của chương.
- **Nền video của truyện** (`bg_file`, `bg_hash`, `bg_from_thumbnail`, ô "dùng thumbnail làm nền" trong popup sửa truyện) không còn ý nghĩa: bỏ khỏi UI; cột DB bỏ hoặc để yên không dùng (người xây dựng chọn). Thumbnail vẫn giữ để hiện trong app (và ảnh bìa AI vẫn dùng).

**Thư viện cũ.** Người dùng chưa có thư viện thật (chốt 2026-12-13), nên **không làm chuyển đổi**: migration chỉ đổi schema; chương đã có `.mp4` theo chương (định dạng cũ) được coi là **chưa có audio** và tạo lại khi người dùng muốn. File `.mp4` cũ trong `out/` không bị xoá hay đổi tên (n2a không đụng file nó không còn quản lý). Không cần đọc dữ liệu `video_*` cũ để giữ trạng thái.

**Tạo audio theo khoảng chương.** Màn hình truyện cho chọn một khoảng chương (từ … đến …) để tạo job audio, ngoài các cách chọn đang có. Đây là cách chính với truyện lưu từ Discover.

**Job tự động (`autoJob`).** Giữ cho chương thêm tay (upload `.txt`). Chương đến từ nguồn: xem 5.4 (mặc định không tự tạo audio).

### 5.3 Video ghép

**Kho tài nguyên** *(quyết định của Claude)*. Nằm trong thư mục thư viện, dùng chung cho mọi truyện:

```
<thư mục thư viện>/
  assets/
    video/<id>.mp4      # bản đã chuẩn hoá của video nguồn
    sound/<id>.<ext>    # âm thanh nền
```

- Thêm video nguồn: chọn file → app **chuẩn hoá một lần** (ở nền, có tiến độ) về cùng độ phân giải, số hình/giây, codec H.264, pixel format, và tách sẵn âm thanh gốc theo một định dạng thống nhất, để mọi video nguồn nối và lặp được bằng chép thẳng luồng. Giữ tên gốc để hiển thị. Thông số chuẩn (độ phân giải, fps, GOP) để lại cho người xây dựng; mặc định đề xuất 1280×720 như video hiện nay.
- Thêm âm thanh nền: chọn file (mp3/m4a/wav/ogg…), chuẩn hoá hay không do người xây dựng chọn.
- Xoá, đổi tên hiển thị trong kho. Xoá một tài nguyên không làm hỏng video đã tạo.

**Hộp "Tạo video"** (từ màn hình truyện):

```
┌ Tạo video ─ Đấu Phá Thương Khung ───────────────┐
│ Chương  [ 1 ] → [ 20 ]   ≈ 4 giờ 12 phút         │
│ Hình    mua-dem.mp4, que-lua.mp4     [+ thêm]    │
│ Nền     mua-nhe.mp3                  [+ thêm]    │
│ Giọng đọc      ━━━━━━━━━━━━━●── 100%             │
│ Âm thanh nền   ━━━●──────────── 25%              │
│ Tiếng video    ●─────────────── 0%               │
│ [Nghe thử 30 giây]              [Huỷ] [Tạo video]│
└──────────────────────────────────────────────────┘
```

- **Khoảng chương** liên tục theo thứ tự hiện tại của truyện. Hiện tổng thời lượng ước tính.
- **Lớp hình:** danh sách video nguồn (≥ 1), phát nối tiếp theo thứ tự, hết danh sách thì quay lại đầu, cho tới hết giọng đọc.
- **Lớp nền:** danh sách âm thanh nền (≥ 0), cũng nối tiếp và lặp.
- **Ba thanh âm lượng:** giọng đọc, âm thanh nền, tiếng gốc của video nguồn (mặc định 0). Thang và giới hạn trên (có cho > 100% không) để lại cho người xây dựng.
- **Nghe thử 30 giây** bản trộn (chỉ âm thanh, hoặc một đoạn video ngắn) trước khi tạo.
- App **nhớ bản trộn lần trước của từng truyện** (danh sách tài nguyên + âm lượng) làm mặc định lần sau.
- **Chỉ tạo được khi mọi chương có nội dung trong khoảng đã có audio không lệch.** Thiếu/lệch thì hộp báo các chương đó và cho đưa chúng vào hàng chờ tạo audio trước.
- **Chương không có nội dung trong khoảng** (bị khoá, không còn ở nguồn, chưa tải/lỗi tải) *(quyết định của Claude)*: không chặn khoảng chương, nhưng hộp **liệt kê rõ** các chương sẽ bị bỏ qua ("bỏ qua 3 chương bị khoá: 120, 121, 122") và nút tạo đổi thành "Tạo video (bỏ qua 3 chương)". Mốc chương và `.srt` chỉ gồm các chương có mặt; tên file vẫn theo khoảng người dùng chọn. Cùng quy tắc cho job audio theo khoảng chương (5.2): chương không có nội dung không vào job, và hộp chọn khoảng báo số chương bị bỏ qua. Lý do: chương khoá thường nằm thành dải ở cuối truyện; chặn cả khoảng thì người dùng phải tự chia, còn bỏ qua âm thầm thì phạm phản mục tiêu.

**Kết quả.**
- Một `.mp4` có **mốc chương** (chapter metadata, trình phát nhảy được giữa các chương; tên mốc = tiêu đề chương) và một `.srt` **nối liền** (mốc thời gian cộng dồn qua các chương, khớp với khoảng lặng giữa các chương nếu có).
- Đặt trong `<slug-truyện>/video/`, tên theo khoảng chương, ví dụ `Chương 0001–0020.mp4` *(quyết định của Claude; mẫu tên cụ thể để lại cho người xây dựng, phải an toàn trên Windows)*. Trùng tên thì không ghi đè âm thầm (thêm hậu tố hoặc hỏi).
- Ghi file tạm rồi đổi tên như mọi đầu ra khác.

**Chạy nền.** Tạo video là một loại job trong hàng chờ của worker (cùng hàng chờ với audio, chạy tuần tự) *(quyết định của Claude)*: có tiến độ, tạm dừng/huỷ được, thoát app giữa chừng thì lần sau làm lại job đó (không cần làm tiếp từ giữa).

**Không có lệch phiên bản cho video.** Video là bản xuất một lần. Audio chương đổi sau đó thì video cũ vẫn để nguyên; muốn bản mới thì tạo lại. *(quyết định của Claude)* Màn hình truyện liệt kê các video đã tạo (khoảng chương, thời lượng, ngày tạo) và nút mở thư mục `video/`.

**Hiệu năng (theo hướng 4.2 A).** Lớp hình được dựng bằng cách nối danh sách video nguồn đã chuẩn hoá và lặp bằng chép thẳng luồng tới đủ độ dài; chỉ âm thanh được trộn và mã hoá. Mục tiêu: video 4 giờ tạo xong trong vài phút trên máy người dùng. Cách cụ thể (concat demuxer, `-stream_loop`, cắt ở cuối) để lại cho người xây dựng; phải kiểm trình phát (VLC, MPC-HC) tua được và không lệch tiếng/hình ở chỗ nối.

### 5.4 Discover và nguồn truyện

**Giao diện nguồn** (`src/core/sources/`), mỗi nguồn một module:
- `suggestions()`: các danh sách đề xuất (ví dụ "Bảng xếp hạng", "Truyện mới ra mắt"), mỗi mục: tên, ảnh bìa, tác giả, số chương nếu có, địa chỉ truyện.
- `search(query)`.
- `story(url)`: thông tin truyện (tên, tác giả, mô tả, ảnh bìa, thể loại, số chương).
- `toc(url)`: mục lục đầy đủ (thứ tự, tiêu đề, địa chỉ chương, chương có bị khoá không nếu mục lục cho biết). Tự đi qua các trang mục lục.
- `chapter(url)`: nội dung chương, hoặc kết quả **bị khoá** / **lỗi** rõ ràng.
- Lõi `sources` gọi mạng bằng `fetch` như `core/providers` (dùng lại cách phân loại lỗi tạm thời/cố định của `http.ts`); không import `core/library`. Bộ phân tích HTML: người xây dựng chọn (một thư viện nhỏ được phép thêm; lõi chạy trong Node, không có DOM).
- Danh sách nguồn có sẵn trong code (bản đầu: `webnovel-vn`). Bật/tắt và tuỳ chọn của từng nguồn lưu trong `config.json` của người dùng (như provider), không trong thư viện. *(quyết định của Claude)*
- Mọi lệnh gọi mạng chạy ở main/tiến trình nền, không ở renderer (CSP của renderer chặn).

**Tab Discover:**

```
Discover   [ Tìm trên mọi nguồn…              ]
── webnovel.vn · Bảng xếp hạng ──────────────
[bìa][bìa][bìa][bìa][bìa]  →
── webnovel.vn · Truyện mới ra mắt ──────────
[bìa][bìa][bìa][bìa][bìa]  →

Chi tiết truyện: bìa · tác giả · 3.635 chương (≈ N chương miễn phí) · mô tả
                 [Lưu vào thư viện]   (đã lưu → Mở truyện)
```

- Mặc định: các hàng đề xuất của mọi nguồn đang bật.
- Tìm kiếm gửi tới mọi nguồn đang bật cùng lúc; kết quả về đến đâu hiện đến đó; nguồn lỗi thì báo riêng, không làm hỏng kết quả nguồn khác.
- Bật/tắt nguồn trong Cài đặt.
- Truyện đã lưu hiện "Đã lưu" và nút mở truyện, không cho lưu trùng (nhận theo nguồn + địa chỉ truyện).

**Lưu vào thư viện.**
- Tạo truyện mới: tên, mô tả, ảnh bìa nguồn làm thumbnail, nguồn + địa chỉ truyện. Giọng/tốc độ theo mặc định như truyện thường.
- Tải mục lục, thêm **mọi chương** vào truyện theo thứ tự nguồn, rồi **tải văn bản các chương ở nền** (văn bản nhẹ: 2.000 chương ≈ 30 MB). Chương bị khoá vẫn có mặt trong danh sách với trạng thái **bị khoá**, không tải.
- **Không tự tạo audio** cho các chương này, dù `autoJob` bật.
- App chuyển sang màn hình truyện.

**Kiểm tra chương mới.**
- Kích hoạt: nút "Kiểm tra chương mới"; và nếu bật tuỳ chọn của truyện: tự kiểm khi mở app và định kỳ khi app chạy (khoảng mặc định vài giờ, để lại cho người xây dựng).
- Tải mục lục, so theo địa chỉ chương (`chapters.source_url`, đã có chỉ mục duy nhất theo truyện). Chương có ở nguồn mà chưa có trong thư viện → thêm cuối theo thứ tự nguồn, tải văn bản ở nền. Chương trước đây bị khoá nay đã miễn phí → tải văn bản.
- Báo: nhãn "+N chương mới" ở thư viện; thông báo hệ thống nếu cửa sổ đang ẩn (cơ chế `queue-notify` đã có).
- Tuỳ chọn riêng từng truyện **"Tự tạo audio cho chương mới"**, mặc định tắt. Bật thì chương mới được thêm bởi lần kiểm tra (không phải lần lưu đầu) vào hàng chờ audio.

**Đồng bộ nội dung với nguồn** (nút "Đồng bộ với nguồn", cho mọi chương hoặc một khoảng):

| Trường hợp | Xử lý |
|---|---|
| Nội dung giống hệt | Không làm gì |
| Nội dung khác | Cập nhật văn bản; chương đã có audio hiện **cảnh báo lệch phiên bản**, không tự tạo lại |
| Tiêu đề đổi | Cập nhật tiêu đề |
| Chương đã **sửa tay** trong app | Không ghi đè; báo "chương N khác nguồn" để người dùng chọn ghi đè hay giữ |
| Chương **không còn ở nguồn** | Không xoá; gắn nhãn "không còn ở nguồn" |
| Nguồn **đổi thứ tự** | Sắp lại các chương từ nguồn theo thứ tự nguồn; chương thêm tay giữ vị trí tương đối *(quyết định của Claude)* |

"Sửa tay" = văn bản chương được thay qua app (sửa, upload lại) sau lần tải cuối từ nguồn; cần một cờ hoặc hash "văn bản lấy từ nguồn" để phân biệt. *(quyết định của Claude)*

**Tải chương: hàng chờ riêng.**
- Tách khỏi hàng chờ TTS (hai dịch vụ khác nhau, chạy song song được). Màn hình Jobs hiện tiến độ ("Tải chương 120/1.842"). Chạy ở main hay một tiến trình nền riêng: để lại cho người xây dựng, miễn không chặn UI và dừng sạch khi thoát.
- **Lịch sự với nguồn:** mỗi nguồn tối đa 1–2 lượt cùng lúc, có nghỉ giữa các lượt, lùi lại khi gặp 429/5xx. Thông số cụ thể để lại cho người xây dựng.
- **Làm tiếp được:** thoát app giữa chừng thì lần sau tải tiếp các chương chưa có văn bản.
- **Kiểm nội dung trước khi nhận** (phản mục tiêu 1): trang khoá → "bị khoá"; nội dung quá ngắn, trang lỗi, trang chặn/đăng nhập, không tìm thấy khối nội dung → "lỗi tải" kèm nút thử lại. Ngưỡng cụ thể để lại cho người xây dựng.
- **Dọn văn bản riêng của nguồn** (quảng cáo, "truyện được đăng tại…") nằm trong module nguồn; phần dọn chung (NFC, đoạn, chunk) giữ ở `core/text`.

**Màn hình truyện (truyện từ nguồn):**

```
Đấu Phá Thương Khung · webnovel.vn · 1.842 chương (đã tải 1.842, 12 bị khoá)
[Kiểm tra chương mới] [Đồng bộ với nguồn ▾]  ☐ Tự kiểm  ☐ Tự tạo audio chương mới
Lần kiểm cuối: 13/12 07:10 · +3 chương mới
```

Trạng thái chương thêm: **chưa tải**, **đang tải**, **bị khoá**, **lỗi tải**, **không còn ở nguồn**, ngoài các trạng thái audio hiện có.

Truyện từ nguồn vẫn sửa, xoá, thêm chương `.txt` bằng tay như truyện thường.

## 6. Codebase đang ở đâu so với mục tiêu mới (đánh giá 2026-12-13)

Tại `main` `195df1d`: khoảng 19.000 dòng TypeScript; giai đoạn 0–3a xong, 3b đã bỏ, 3c đã viết nhưng chưa kiểm trên Windows thật; bốn đợt sửa sau review 2026-12-04 đã merge.

**Dùng lại nguyên vẹn (phần lớn công sức đã làm):**
- `core/text` (dọn văn bản, chunk, parity với Python), `core/providers` (Edge, provider custom TTS/ảnh/văn bản, `http.ts`), `core/ai` (ảnh bìa, tóm tắt), `core/subtitles`, `pipeline.ts` tới bước PCM + phụ đề (cache chunk, retry, kiểm độ phủ).
- `core/library`: schema, job, hàng chờ, khoá worker, giữ cache giọng đọc, `pending_deletes`, xuất/nhập cài đặt; `chapters.source_url` + chỉ mục duy nhất đã sẵn cho việc so mục lục.
- App: `Controller`, tiến trình nền, IPC, khay, một bản, menu, thông báo, giao diện phong cách A, Settings, Jobs; bộ cài NSIS per-user.

**Phải đổi:**
- `pipeline.ts`/`media/ffmpeg.ts`: bước cuối mp4 → mp3; `output-files.ts` (cặp `.mp3`/`.srt`).
- `core/library`: cột `video_*` → audio, bỏ lý do lệch "nền", migration schema (không chuyển dữ liệu cũ), job theo khoảng chương, trạng thái chương mới (nguồn), truyện mang nguồn + tuỳ chọn tự kiểm/tự tạo audio.
- Renderer: `StoryScreen` (khoảng chương, khu nguồn, danh sách video), `StoryDialog` (bỏ phần nền), `LibraryScreen` (nhãn chương mới), `JobsScreen` (job tải, job video), `SettingsScreen` (nguồn).
- `thumbnail.ts`: chỉ còn thumbnail cho app, không còn nền video.

**Bỏ:** `src/cli` (~800 dòng + test; các e2e app phải chuyển khỏi CLI trước), launcher Go, `PATH`, gói zip SEA, `interrupt.mjs`, `docs/cli-json.md`, phần CLI của boundaries/README/AGENTS, fuse `runAsNode`.

**Viết mới:** `core/sources` + nguồn `webnovel-vn` + hàng chờ tải + tab Discover; kho tài nguyên + chuẩn hoá + job video ghép + hộp "Tạo video".

**Việc còn treo từ trước vẫn còn giá trị:**
- Thay đổi workflow làm tay (`docs/ci-workflow-changes.md`, "chưa áp dụng"): trigger `push`, `permissions`, `timeout-minutes`, job `e2e-app`. Khối `installer.yml` trong `docs/ci-installer.md` phải bỏ bước launcher Go trước khi dán.
- Thay đổi workflow chưa commit trong working tree (`execute-plan.yml`, `.github/actions/plan-runner-setup/`): không thuộc tài liệu này.
- Các mục "chưa kiểm được" của review (Windows thật, nghìn chương, renderer 0% unit test).

## 7. Các giai đoạn tiếp theo

Thứ tự *(quyết định của Claude, người dùng có thể đổi)*. Mỗi giai đoạn có spec và kế hoạch riêng trước khi làm.

| # | Giai đoạn | Mục tiêu | Phụ thuộc |
|---|---|---|---|
| 4 | **Bỏ CLI** | Xoá CLI và mọi thứ chỉ tồn tại vì nó (5.1); CI, smoke, e2e, bộ cài, README, AGENTS khớp lại | — |
| 3c' | **Đóng giai đoạn 3c (rút gọn)** | Áp dụng thay đổi workflow, có artifact bộ cài trên CI, kiểm điều kiện 1, 2, 5–8 trên Windows thật | 4 (bộ cài không còn launcher/`PATH`) |
| 5 | **Audio theo chương** | mp3 + srt, bỏ nền video của chương, job theo khoảng chương (5.2); không chuyển thư viện cũ | 4 |
| 6 | **Discover và nguồn webnovel.vn** | `core/sources`, tab Discover, lưu truyện, hàng chờ tải, kiểm tra chương mới, đồng bộ (5.4) | 5 (trạng thái audio, "tự tạo audio chương mới") |
| 7 | **Video ghép** | Kho tài nguyên, chuẩn hoá, hộp "Tạo video", job video, mốc chương, srt nối liền (5.3) | 5 |
| Sau | — | Đăng nhập tài khoản nguồn để đọc chương đã mua (không bao giờ tự tiêu xu); thêm nguồn; provider TTS khác | — |

Lý do thứ tự: bỏ CLI trước để mọi việc sau không phải giữ hai cửa vào, và bộ cài 3c được kiểm ở dạng cuối cùng. Audio theo chương là nền của cả Discover lẫn video. Discover đi trước video vì nó thay vai trò crawler (đưa chương vào thư viện); video là bước dùng thêm. 6 và 7 độc lập với nhau, đổi thứ tự được.

3c' có thể làm song song với 5 khi người dùng có thời gian thử trên Windows; điều kiện 7 (dùng thật 3 ngày) nên chạy trên bản đã có 5.

## 8. Để lại cho người xây dựng

- Thông số MP3; thông số chuẩn hoá video nguồn; cách nối/lặp/cắt bằng ffmpeg; định dạng mốc chương.
- Thư viện phân tích HTML; nơi chạy hàng chờ tải (main hay tiến trình nền); nhịp tải, số lượt cùng lúc, lùi lại; khoảng tự kiểm định kỳ; ngưỡng "nội dung quá ngắn".
- Tên cột, migration cụ thể, tên trạng thái; cách lưu cờ "sửa tay".
- Smoke thay cho smoke CLI; cách giữ e2e Electron hiện có chạy được không qua CLI.
- Mẫu tên file video, thang âm lượng, cách nghe thử 30 giây.
