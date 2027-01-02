# n2a — Roadmap

> Roadmap chính và nơi theo dõi tiến độ. Cập nhật lần cuối: **2026-12-31**.
> Thiết kế chi tiết của các giai đoạn 4–7: [định hướng mới 2026-12-13](superpowers/specs/2026-12-13-dinh-huong-moi-design.md).

**Cách dùng tài liệu này**
- Mỗi giai đoạn có một danh sách việc. Xong việc nào thì đánh `[x]` và ghi ngày, commit hoặc PR bên cạnh nếu có.
- Trước khi làm một giai đoạn: viết spec (`docs/superpowers/specs/`) và plan (`docs/superpowers/plans/`), rồi gắn link vào dòng "Spec / plan" của giai đoạn đó.
- Đổi mục tiêu hay thứ tự giai đoạn thì sửa ở đây trước, rồi ghi một dòng vào [Nhật ký định hướng](#6-nhật-ký-định-hướng).

## Đang ở đâu

| | |
|---|---|
| **Giai đoạn đang làm** | 7b (nghe thử 30 giây, đo và kiểm trên Windows thật): làm xong phần code, chờ kiểm trên Windows |
| **Đã xong** | 0, 1a, 1b, 2, 3a, các đợt sửa sau review 1–4, provider custom, ảnh bìa AI, xuất/nhập cài đặt, giữ cache giọng đọc, 4 (bỏ CLI), 3c' (bộ cài, kiểm bằng CI `windows-latest`), 5 (audio theo chương, PR #18), 6a (Discover và nguồn webnovel.vn, 2026-12-14), làm lại giao diện (PR #19, 2026-12-14), 6b (đồng bộ nguồn, PR #20, 2026-12-15), 7a (video ghép, PR #21, 2026-12-16), nguồn truyenhh.com (2026-12-28), nguồn metruyenchu.com.vn (2026-12-30), điều khiển việc tải truyện (2026-12-31) |
| **Chưa kiểm** | Khay hệ thống, hộp hỏi xoá cấu hình khi gỡ, khởi động lại Windows giữa chừng, SmartScreen, dùng thật nhiều ngày (chấp nhận theo quyết định 2026-12-13; bộ cài có giai đoạn 5 đã có trên CI, dùng thật nên chạy trên bản này). Màn hình truyện của giai đoạn 5 chưa xem bằng mắt trên Electron thật (xem [§5](#5-việc-tồn-đọng-và-chưa-kiểm)) |
| **Đã bỏ** | 3b — trình phát trong app · CLI và crawler (2026-12-13) |
| **Chặn bởi người dùng** | Không có |

## 1. Mục đích

Người dùng nghe tiểu thuyết tiếng Việt **ở nền trên PC Windows**, thay cho việc đọc. n2a là **một app desktop cá nhân** quản lý một thư viện truyện:
- Tìm truyện nổi bật từ vài nguồn trong **tab Discover** rồi lưu vào thư viện (hoặc thêm chương bằng file `.txt`).
- Mỗi chương thành **audio** (`.mp3` + `.srt`).
- Khi muốn thì ghép một khoảng chương thành **một video dài vài giờ**: hình từ video nguồn, âm thanh nền kiểu ASMR, giọng đọc.
- Người dùng xem và nghe bằng **trình phát ngoài** (VLC, MPC-HC…).

Sản phẩm chỉ phục vụ một người, trên một máy. Không chia sẻ cho người khác; GitHub release (từ 2026-12-24) chỉ để tải bộ cài cho tiện.

## 2. Mục tiêu, không làm, phản mục tiêu

**Mục tiêu**
- App desktop chạy native trên Windows, cài bằng bộ cài, chạy nền ở khay hệ thống. App là cách dùng duy nhất (không có CLI).
- Thư viện nhiều truyện, nhiều chương. Thấy trạng thái từng chương: có chữ, đang tải, bị khoá, đang xử lý, có audio, lệch, lỗi.
- **Discover:** đề xuất từ các nguồn đang bật, tìm kiếm trên mọi nguồn, bật/tắt từng nguồn. Lưu truyện thì tải chương ở nền. Có kiểm tra chương mới và đồng bộ nội dung với nguồn. Nguồn đầu tiên là webnovel.vn, chỉ lấy chương miễn phí.
- **Audio theo chương:** `.mp3` + `.srt`. Chương bị sửa nội dung, hoặc truyện đổi giọng hay tốc độ, sau khi đã có audio thì hiện **cảnh báo lệch phiên bản**. Người dùng quyết định có tạo lại không.
- **Video ghép:** chọn một khoảng chương. Lớp hình là danh sách video nguồn, lớp nền là danh sách âm thanh nền, cả hai lặp lại. Âm lượng chỉnh riêng cho giọng đọc, âm thanh nền và tiếng gốc của video. Kết quả là một `.mp4` có mốc chương và một `.srt` nối liền.

**Không làm**
- Upload YouTube, chia sẻ. Bản web, đăng nhập, giao diện điện thoại. Bản macOS/Linux (lõi trung lập nền tảng, chỉ chạy test trên CI Linux).
- CLI. Crawler quét cả website hay tự nạp truyện người dùng chưa chọn.
- Đăng nhập tài khoản nguồn, đọc chương bị khoá, tiêu xu. Vượt khoá, giả mạo user-agent.
- Trình phát trong app.
- Ký số bộ cài.
- Mỗi nhân vật một giọng, nhạc nền trong audio chương, chuẩn hoá tiếng Việt chuyên sâu.

**Phản mục tiêu** (chạy được vẫn tính là thất bại)
- **Âm thầm thiếu hoặc lặp nội dung** trong audio của một chương. Audio chỉ được đánh dấu "xong" khi đủ nội dung.
- **Âm thầm nhận chương thiếu nội dung từ nguồn:** chương khoá, trang lỗi, trang chặn hay trang đăng nhập bị lưu như văn bản rồi đem đọc.
- **Mất công đã làm:** lỗi mạng, tắt app hay tắt máy giữa chừng thì lần sau làm tiếp, không làm lại từ đầu.
- Lưu một truyện từ Discover mà tự sinh hàng chờ TTS hàng nghìn chương.
- Tải dồn dập làm nguồn chặn, rồi cứ gọi tiếp sau khi đã bị chặn. n2a tự đổi giới hạn tải của người dùng, hay gọi thẳng bằng IP nhà khi nguồn đã bật proxy.
- Đồng bộ ghi đè chương người dùng đã sửa tay mà không hỏi.
- Phụ đề lệch thời gian so với giọng đọc đến mức không dùng được.
- Thư viện chỉ đọc được qua app: file audio, video, phụ đề phải nằm trong thư mục có tên dễ hiểu.
- Tạo một video vài giờ mà mất hàng giờ và chiếm máy suốt thời gian đó.
- App chỉ chạy được trong WSL mà không chạy được trên Windows thật.

## 3. Ràng buộc và quyết định đã chốt

Các quyết định từ roadmap gốc (2026-11-30) vẫn còn hiệu lực, kèm phần thay đổi ngày 2026-12-13.

**Môi trường**
- Code trong **WSL2**, app phải **build và chạy trên Windows**. CI GitHub Actions test trên Linux và `windows-latest`, build bộ cài trên Windows. Người dùng tải bộ cài từ GitHub release (đẩy tag `vX.Y.Z`, xem [ci-installer.md](ci-installer.md)) hoặc artifact CI. Cổng merge phải chờ CI Windows xanh (gồm job `installer`). Đây là quy ước tự giữ: chưa bật branch protection hay ruleset (trước 2026-12-16 repo private ở gói Free nên không bật được; nay repo public thì bật được).
- Repo GitHub **public** (từ 2026-12-16, trước đó private). Log Actions, issue và PR cũng công khai.
- Văn bản truyện có bản quyền: **không commit nội dung truyện thật**. Fixture HTML của nguồn phải thay phần nội dung chương bằng văn bản giả.

**Kiến trúc**
- **TypeScript + Electron.** Lõi `src/core` là TypeScript thuần, không import Electron. App gồm `src/main`, `src/preload`, `src/renderer`. Việc nặng (TTS, ffmpeg, tải chương) không chạy trong renderer.
- **Thư viện = thư mục + SQLite.** Thư mục gốc do người dùng chọn. Nội dung nằm trên đĩa, đọc được bằng mắt. Trạng thái nằm trong `library.db` (`node:sqlite`, WAL, giao dịch ngắn). Mọi tiến trình mở DB chạy phía Windows.
- **Một worker chuyển thể tại một thời điểm** trên toàn thư viện (khoá trong DB), vì edge-tts dễ bị chặn.
- **Provider TTS:** Edge (mặc định `vi-VN-HoaiMyNeural`) cùng các provider custom tương thích OpenAI do người dùng khai báo (đọc, tạo ảnh, văn bản). Gọi REST bằng `fetch`, không dùng SDK. Key nằm trong `config.json` của người dùng, không nằm trong thư viện.
- **Nguồn truyện:** mỗi nguồn là một module TypeScript trong `src/core/sources/`. Trang có HTML mẫu để test. User-agent trung thực `n2a/<phiên bản>`, tôn trọng `robots.txt`; nguồn từ chối thì báo rõ. Được vượt rào kỹ thuật (chữ mã hoá, trang cần JavaScript, chặn DevTools) với nội dung trang vốn hiện cho mọi khách không cần tài khoản (người dùng quyết định 2026-12-30). Ngoại lệ: tìm kiếm truyenhh.com (`/?s=`) bỏ qua `robots.txt`, chỉ khi người dùng bấm Tìm; người dùng chấp nhận rủi ro vì dùng cá nhân (2026-12-28). Ngoại lệ thứ hai: mục lục xtruyen.vn (`/api/web/chapters`), chạy cả ở nền; người dùng đồng ý 2026-12-30. Bật/tắt nguồn lưu trong `config.json`.
- **Giới hạn tải và proxy** ([spec](superpowers/specs/2026-12-31-proxy-nguon-truyen-design.md), người dùng quyết định 2026-12-31): không còn khoảng cách cứng 1 giây giữa hai lượt. Mỗi nguồn có giới hạn tải theo giây, phút, giờ, tính cho từng IP; mặc định 5 lượt/giây (một hằng số của app, `config.json` chỉ lưu số người dùng đặt). **Chỉ người dùng sửa giới hạn**; n2a chỉ đề xuất khi IP bị chặn. Mỗi trang vẫn một lượt một lúc. Lỗi thì thử lại ngay 2 lần, không chờ `Retry-After`; hết cách thì dừng nguồn, báo và chờ người dùng bấm, không tự chạy lại. Nguồn có thể bật **Dùng proxy** (mặc định tắt): mọi lượt của nguồn đó đi qua danh sách `proxies.txt` do người dùng nạp, theo một trong ba chế độ (Cố định, Lần lượt, Mỗi lượt gọi), không bao giờ gọi thẳng, không bao giờ tắt kiểm tra chứng chỉ. Không tự thu thập proxy, không giả trình duyệt; proxy chỉ cho nguồn truyện (không cho TTS, AI, cập nhật app).
- **Video ghép:** video nguồn được chuẩn hoá một lần khi thêm vào kho, rồi lặp bằng chép thẳng luồng. Chỉ phần âm thanh được trộn và mã hoá lại.
- `ffmpeg.exe` và `ffprobe.exe` đóng gói kèm app.

**Quy tắc thư viện**
- Thêm một file `.txt` vào truyện là thêm một chương mới ở cuối, với id cố định. Thứ tự là một trường riêng (kéo thả). Đổi thứ tự **không** làm audio lỗi thời; app chỉ đổi tên file trong `out/`.
- **Lệch phiên bản:** văn bản, provider/giọng hay tốc độ khác lúc tạo audio thì hiện cảnh báo và nút tạo lại. **Không tự động tạo lại.** Đổi thumbnail không gây lệch. Video ghép không có cảnh báo lệch: video là bản xuất một lần.
- Văn bản chương chỉ thay đổi qua app. Sửa tay file trong `text/` thì app không phát hiện.
- Tên file an toàn trên Windows: bỏ ký tự cấm, tránh tên dành riêng, đường dẫn ngắn, NFC. Ghi ra file tạm rồi mới đổi tên.
- Chương từ nguồn được nhận diện theo địa chỉ gốc (`chapters.source_url`, duy nhất trong mỗi truyện).
- Bố cục thư viện (sau giai đoạn 5–7):

```
<thư mục thư viện>/
  library.db
  _assets/video/<id>.mp4 · _assets/sound/<id>.m4a  # kho video nguồn (đã chuẩn hoá) và âm thanh nền; `_` để không trùng slug truyện
  <slug-truyện>/
    thumbnail.*                        # ảnh hiện trong app
    text/<id-chương>.txt
    out/00001 - <tiêu đề>.mp3 / .srt   # audio từng chương
    video/<khoảng chương>.mp4 / .srt   # video ghép
  .work/                               # cache chunk, file tạm (giữ 48 giờ mặc định)
```

**Nghiệp vụ chuyển thể:** xem [nghiep-vu.md](nghiep-vu.md). Gồm làm sạch văn bản, chia đoạn, thử lại tối đa 4 lần với lỗi tạm thời, kiểm tra audio cụt, và không xuất file khi còn chunk lỗi.

## 4. Các giai đoạn và tiến độ

| # | Giai đoạn | Trạng thái |
|---|---|---|
| 0 | Khung dự án và CI | ✅ Xong |
| 1a | Lõi TypeScript tương đương bản Python (Python chỉ còn ở nhánh `backup`) | ✅ Xong |
| 1b | Phụ đề `.srt` (và video theo chương, đã thay bằng `.mp3` ở giai đoạn 5) | ✅ Xong |
| 2 | Thư viện, job, hàng chờ (CLI đã bỏ ở giai đoạn 4) | ✅ Xong |
| 3a | App quản lý thư viện | ✅ Xong |
| 3b | Trình phát trong app | ❌ Đã bỏ (thay bằng nút "Mở thư mục") |
| — | Provider custom, ảnh bìa AI, xuất/nhập cài đặt, giữ cache giọng đọc, giao diện phong cách A, sửa sau review (đợt 1–4) | ✅ Xong |
| 4 | **Bỏ CLI** | ✅ Xong |
| 3c' | Đóng 3c (rút gọn): bộ cài trên Windows | ✅ Xong (kiểm bằng CI `windows-latest`) |
| 5 | Audio theo chương | ✅ Xong (PR #18) |
| 6a | Discover + nguồn webnovel.vn: đưa truyện vào thư viện | ✅ Xong (2026-12-14) |
| — | Làm lại giao diện: trang truyện phân trang, ngăn chương, Discover, Job, Cài đặt | ✅ Xong (PR #19, 2026-12-14) |
| 6b | Giữ truyện khớp với nguồn: chương mới, đồng bộ | ✅ Xong (PR #20, 2026-12-15) |
| 7a | Video ghép: kho tài nguyên, hộp "Tạo video", job video, danh sách video đã tạo | ✅ Xong (PR #21, 2026-12-16) |
| 8.1 | Làm sạch văn bản, đợt 1: quy tắc ba cấp, cắt watermark, sửa chữ che, danh sách duyệt (schema 14) | ✅ Xong (2026-12-29) |
| 8.2 | Làm sạch văn bản, đợt 2: rút khoảng lặng trong audio, cấu hình theo provider | Xong phần code (2026-12-29); còn mở: nghe lại trên chương Edge thật ở tốc độ 1.0 và 1.5, và nghe một chỗ ngắt cảnh |
| 8.3 | Làm sạch văn bản, đợt 3: AI đề xuất quy tắc cho từng truyện (tên riêng, từ nước ngoài, viết tắt, ký hiệu, chữ che, lỗi chính tả nhìn thấy được, dòng lặp; schema 16) | Xong phần code (2026-12-30); còn mở: thử với model thật trên truyện thật, xem giao diện tab "AI đề xuất" trên Windows |
| 8.4 | Cấu hình chung cho normalize: cấp Chung, năm công tắc, truyện kế thừa, ghi đè hoặc tắt (schema 15) | Xong phần code (2026-12-29); còn mở: xem giao diện Cài đặt > Chuẩn hoá văn bản và tab Quy tắc trên Windows |
| 7b | Video ghép: nghe thử 30 giây, đo và kiểm trên Windows thật | Làm xong phần code, chờ kiểm trên Windows |
| — | Điều khiển việc tải truyện: dừng gọn khi trang giới hạn, Dừng / Tiếp tục, Tải nội dung chương đã chọn, tự kiểm mỗi ngày chỉ đọc phần cuối mục lục (schema 17) | Xong phần code (2026-12-31); còn mở: xem giao diện trên Windows, thử với truyện dài thật trên truyenhh.com |

**Thứ tự:**
- Bỏ CLI trước, để các việc sau chỉ phải giữ một cửa vào và bộ cài được kiểm ở dạng cuối cùng (đã xong 4 và 3c').
- Audio theo chương là nền cho cả Discover lẫn video.
- Discover đi trước video vì nó là đường đưa chương vào thư viện. Hai giai đoạn 6 và 7 đổi thứ tự cho nhau được.
- Giai đoạn 6 chia làm 6a (đưa truyện vào thư viện) và 6b (giữ truyện khớp với nguồn): 6a xong là nghe được truyện từ nguồn; 6b có các quy tắc đồng bộ dễ sai nhất nên review riêng.
- 3c' đã đóng bằng CI. Việc dùng thật nhiều ngày (chưa làm) nên chạy trên bản đã có giai đoạn 5 (đã xong).

### Giai đoạn 4 — Bỏ CLI
Spec / plan: [spec](superpowers/specs/2026-12-13-giai-doan-4-bo-cli-design.md) · plan đã xoá sau PR #17 (xem lịch sử git) · Thiết kế: [định hướng mới §5.1](superpowers/specs/2026-12-13-dinh-huong-moi-design.md)
- [x] Viết spec và plan (2026-12-13)
- [x] E2e Electron (`app.mjs`, `worker-fail.mjs`, `packaged.mjs`, `lib/harness.mjs`) dựng dữ liệu và đọc trạng thái mà không qua CLI (2026-12-13)
- [x] Viết smoke mới thay cho smoke chạy CLI (`scripts/smoke.mjs`) (2026-12-13)
- [x] Áp dụng mục D của `docs/ci-workflow-changes.md` vào `ci.yml`; xoá script `test:e2e` và file giữ chỗ `ctrlc-helper.cs` (2026-12-13)
- [x] Xoá `src/cli`, `scripts/build-cli.mjs`, `build:cli`, `interrupt.mjs`, `ctrlc-helper.cs` (2026-12-13)
- [x] Xoá launcher Go (`tools/launcher`, `test:launcher`), phần `PATH` trong bộ cài (`installer/path.ps1`, `installer.nsh`, `electron-builder.yml`); tắt fuse `runAsNode` (2026-12-13)
- [x] Xoá gói zip SEA (`package:win`, `postject`, artifact `n2a-windows`) (2026-12-13)
- [x] Bỏ luật `cli` trong `src/boundaries/`; bỏ phần chỉ phục vụ CLI trong `Controller` (2026-12-13)
- [x] Viết lại [ci-installer.md](ci-installer.md) (bỏ bước launcher) và mục D của [ci-workflow-changes.md](ci-workflow-changes.md) (2026-12-13); mục D đã áp dụng vào `ci.yml` (2026-12-13)
- [x] README cho người dùng cuối, AGENTS.md, [thiet-ke-he-thong.md](thiet-ke-he-thong.md), [nghiep-vu.md](nghiep-vu.md) bỏ phần CLI (2026-12-13)

### Giai đoạn 3c' — Đóng giai đoạn 3c (rút gọn)
Spec: [giai đoạn 3c](superpowers/specs/2026-11-30-n2a-phase-3c-design.md) (đã bỏ điều kiện 3, 4, 4b)
> **Quyết định 2026-12-13:** CI xanh trên `windows-latest` thay cho kiểm tay trên máy Windows thật. Workflow `Installer` chạy `scripts/e2e/installer-windows.mjs` ([ci-installer.md](ci-installer.md)). CI không kiểm được: khay hệ thống, hộp hỏi xoá cấu hình khi gỡ, khởi động lại Windows giữa chừng, SmartScreen, và việc dùng thật nhiều ngày.
- [x] Áp dụng [ci-workflow-changes.md](ci-workflow-changes.md) mục A–C, dòng "Trạng thái" là `đã áp dụng` (2026-12-13)
- [x] Thêm `.github/workflows/installer.yml` từ [ci-installer.md](ci-installer.md), có thêm bước cài thật (2026-12-13)
- [x] Đk 1: CI tạo artifact bộ cài trên `windows-latest` (2026-12-13)
- [x] Đk 2: cài cho người dùng (`%LOCALAPPDATA%`, `perMachine: false`), có shortcut Start menu, app đã cài chuyển xong một chương bằng ffmpeg đi kèm (CI, 2026-12-13). Runner có Node và quyền admin; app không dùng chúng
- [x] Đk 5: chỉ chạy được một bản (CI, 2026-12-13). Khay hệ thống và khởi động lại giữa chừng: chấp nhận không kiểm (quyết định trên)
- [x] Đk 6: cài đè giữ nguyên dữ liệu, số phiên bản tăng, gỡ cài đặt giữ thư viện và cấu hình, PATH không đổi (CI, 2026-12-13)
- [x] Đk 7: thay bằng CI xanh trên Windows (quyết định trên); dùng thật nhiều ngày chưa làm
- [x] Đk 8: README cho người dùng cuối (2026-12-13)

### Giai đoạn 5 — Audio theo chương
Spec / plan: [spec](superpowers/specs/2026-12-13-giai-doan-5-audio-theo-chuong-design.md) · plan đã xoá sau PR #18 (xem lịch sử git) · PR #18 (merge 2026-12-13) · Thiết kế: [định hướng mới §5.2](superpowers/specs/2026-12-13-dinh-huong-moi-design.md)
- [x] Viết spec và plan (2026-12-13)
- [x] Pipeline ra `.mp3` + `.srt` (`encodeAudio`; test `ffmpeg.test.ts` kiểm `ffmpeg-static` có libmp3lame trên Linux và Windows) (2026-12-13)
- [x] Đổi DB, lõi và UI từ "video của chương" sang "audio của chương"; bỏ lý do lệch "nền" (2026-12-13)
- [x] Bỏ nền video của truyện khỏi lõi, IPC và UI (`StoryDialog`, `thumbnail.ts`); thumbnail và ảnh bìa AI vẫn giữ (2026-12-13)
- [x] Schema gộp thành phiên bản 9 (`BASE_VERSION`); không chuyển thư viện cũ: thư viện có schema 1–8 bị từ chối bằng `LibraryTooOld`, app báo "thư viện cũ" và cho chọn thư mục khác, file không bị đổi (2026-12-13)
- [x] Tạo job audio theo khoảng chương ("Từ chương … đến …"), bỏ qua chương đã có audio và báo rõ; shift+click chọn liền một dải. Bỏ qua chương không có nội dung để lại cho giai đoạn 6 (2026-12-13)
- [x] Lưu thời lượng audio của mỗi chương (`audio_duration`, dùng cho tạo video) (2026-12-13)
- [x] E2e: flow khoảng chương (`scripts/e2e/flows/range-job.mjs`), smoke và e2e kiểm `.mp3` + `.srt`; tài liệu cập nhật (2026-12-13)
- [x] Sửa sau review: `migrate` từ chối `user_version` 1..8 bằng `LibraryTooOld` cả khi bản cũ nâng DB giữa lúc kiểm và lúc lấy khoá (`c6bf149`); đổi tên chương dở ở bước 2 được làm nốt, không kẹt "mất file" (`14f969a`); README nói rõ cài đè chỉ giữ thư viện từ giai đoạn 5 (`182a4df`) (2026-12-13)
- [x] CI xanh trên PR: `check (windows-latest)`, `installer`, `e2e-app`; `npm run check` 692 test (2026-12-13)

### Giai đoạn 6a — Discover và nguồn webnovel.vn: đưa truyện vào thư viện
Spec / plan: [spec](superpowers/specs/2026-12-13-giai-doan-6a-discover-design.md) · plan đã xoá sau PR #19 (xem lịch sử git) · PR #19 (merge 2026-12-14) · Thiết kế: [định hướng mới §5.4](superpowers/specs/2026-12-13-dinh-huong-moi-design.md)
- [x] Viết spec và plan (2026-12-13)
- [x] Schema 10: migration thật từ 9 (thư viện giai đoạn 5 phải được giữ khi cài đè, không bị từ chối) (2026-12-14)
- [x] `src/core/sources/`: giao diện nguồn, HTTP lịch sự (user-agent `n2a`, `robots.txt`, giới hạn số lượt cùng lúc, lùi lại khi bị từ chối) (2026-12-14)
- [x] Nguồn `webnovel-vn`: đề xuất, tìm kiếm, thông tin truyện, mục lục nhiều trang, nội dung chương, nhận diện chương khoá, lọc rác; fixture HTML đã thay nội dung (2026-12-14)
- [x] Tab Discover: các hàng đề xuất, tìm kiếm trên mọi nguồn, chi tiết truyện, lưu vào thư viện; bật/tắt nguồn trong Cài đặt (2026-12-14)
- [x] Hàng chờ tải chương (tách khỏi hàng chờ TTS, làm tiếp được, kiểm nội dung trước khi nhận) (2026-12-14)
- [x] Trạng thái chương: chưa tải, đang tải, bị khoá, lỗi tải (thử lại) (2026-12-14)
- [x] Job theo khoảng chạy được với truyện hàng nghìn chương (`chapterStatus` dùng chung `keys`, việc để lại từ PR #18) (2026-12-14)
- [x] E2e `scripts/e2e/flows/discover.mjs` (máy chủ giả `scripts/e2e/lib/fixture-server.mjs`), smoke nâng schema 9 → 10, `packaged.mjs` kiểm `discoverSuggestions` (2026-12-14)

### Làm lại giao diện (ngoài kế hoạch, cùng PR #19)
Spec / plan: [spec](superpowers/specs/2026-12-14-lam-lai-giao-dien-design.md) · plan đã xoá sau PR #19 (xem lịch sử git) · bản xem trước: [trang truyện](superpowers/specs/2026-12-14-lam-lai-giao-dien-mockup-trang-truyen.html), [các tab](superpowers/specs/2026-12-14-lam-lai-giao-dien-mockup-cac-tab.html)
- [x] Lõi: `story-page.ts` (nhóm trạng thái, lọc, cắt trang 50/100/200), `job-page.ts`; không đổi schema (2026-12-14)
- [x] Main: scheme `n2a-audio:` phát mp3 của chương, CSP `media-src` (2026-12-14)
- [x] Renderer: kit dùng chung (`kit.tsx`); trang truyện phân trang, bộ lọc, "Đến chương #", chọn qua nhiều trang; ngăn nội dung chương thay hộp sửa chương (2026-12-14)
- [x] Discover (ngăn chi tiết, nhãn "Đã lưu"), Job (lọc, phân trang), Cài đặt (mục lục, provider gộp một khối) theo bố cục mới (2026-12-14)
- [x] Sửa sau rà soát cuối (`088ce76`) và test CI Windows (`ef314c0`) (2026-12-14)

### Giai đoạn 6b — Giữ truyện khớp với nguồn
Spec / plan: [spec](superpowers/specs/2026-12-14-giai-doan-6b-dong-bo-nguon-design.md) · plan đã xoá sau PR #20 (xem lịch sử git) · Thiết kế: [định hướng mới §5.4](superpowers/specs/2026-12-13-dinh-huong-moi-design.md) · Phụ thuộc: 6a
- [x] Viết spec và plan (2026-12-14)
- [x] Kiểm tra chương mới (bấm tay, tự kiểm khi mở app và định kỳ; từ 2026-12-31 tự kiểm mỗi ngày một lần, xem mục Điều khiển việc tải truyện), nhãn "+N mới", thông báo, tuỳ chọn "tự tạo audio chương mới"; chương trước bị khoá nay miễn phí thì tải (2026-12-14, plan đã xoá sau PR #20, xem lịch sử git)
- [x] Đồng bộ nội dung với nguồn (theo bảng ở §5.4, gồm cờ "sửa tay" và nhãn "Khác nguồn"; nguồn đổi thứ tự) (2026-12-14)
- [x] Trạng thái chương: không còn ở nguồn (2026-12-14)
- [x] E2e `scripts/e2e/flows/source-check.mjs` (2026-12-14)
- [x] Chạy tay `npm run test:network` trên WSL: 11 test qua, gồm webnovel.vn và edge-tts thật; 4 test gateway tương thích OpenAI bỏ qua vì không đặt `N2A_OAI_BASE_URL` (2026-12-24)

### Giai đoạn 7 — Video ghép
Spec / plan: [spec](superpowers/specs/2026-12-14-giai-doan-7-video-ghep-design.md) · plan 7a đã xoá sau PR #21 (xem lịch sử git) · [plan 7b](superpowers/plans/2026-12-16-giai-doan-7b-nghe-thu-va-do-that.md) · Thiết kế: [định hướng mới §5.3](superpowers/specs/2026-12-13-dinh-huong-moi-design.md) · Chia 7a (làm trọn đường tạo video) và 7b (nghe thử 30 giây, đo và kiểm trên Windows thật). Kho tài nguyên đổi thành `_assets/` để không trùng slug truyện.
- [x] Viết spec và plan 7a (2026-12-14)

**7a:**
- [x] Schema 12: bảng `assets`, `videos`, `video_jobs`, cột `stories.video_mix` (job video là `jobs.kind = 'video'`); thư viện 9, 10, 11 được nâng lên 12 (2026-12-14)
- [x] `core/media/video.ts`: chuẩn hoá video nguồn (1280×720, 30 fps, H.264, AAC) và âm thanh nền (`.m4a`), probe, dựng video bằng chép thẳng luồng hình (2026-12-14)
- [x] Kho tài nguyên (`_assets/`), tab "Tài nguyên": thêm, chuẩn hoá ở nền, đổi tên, thử lại, xoá video nguồn và âm thanh nền (2026-12-14)
- [x] Mốc chương (`ffmetadata`) và `.srt` nối liền (`concatSrt`), khoảng lặng 1,5 giây giữa chương (2026-12-14)
- [x] Hộp "Tạo video": khoảng chương, chương chưa có audio (nút tạo audio), chương bỏ qua, danh sách hình và nền, ba thanh âm lượng, nhớ bản trộn của từng truyện (2026-12-14)
- [x] Job video trong hàng chờ: kiểm lại khi chạy, chụp đầu vào vào `.work/video-<job>/`, nối và lặp lớp hình bằng chép thẳng luồng, trộn âm thanh, kiểm đầu ra, ghi file tạm rồi đổi tên, không ghi đè (2026-12-14)
- [x] Danh sách "Video đã tạo" trên màn hình truyện, nút "Mở thư mục video", dòng job video trên màn hình Job (2026-12-14)
- [x] E2e `scripts/e2e/flows/video.mjs` (2026-12-14)

**7b:**
- [x] Nghe thử 30 giây trong hộp "Tạo video": `previewMix` / `renderMixPreview`, nút "Nghe thử 30 giây" (2026-12-16)
- [x] Tăng tốc mã hoá tiếng (bản 2026-12-16): AAC `-aac_coder fast`. Kịch bản 4 giờ (20 chương, 2 video nguồn, 1 âm thanh nền): WSL 16 luồng 215,8 s xuống 110,8 s; runner CI (2 lõi, Linux) 732,0 s (2026-12-16)
- [x] Tăng tốc lần hai (2027-01-02, plan `docs/superpowers/plans/2027-01-02-tang-toc-tao-video.md`): `renderVideo` chia tiếng thành đoạn 10 phút khớp biên khung AAC, mã hoá song song rồi nối ADTS và chép vào `.mp4`; bỏ `-aac_coder fast` (trên giọng thật chậm hơn khoảng 20%); hai lớp lặp dùng `aresample async=1`. Cùng kịch bản 4 giờ, đo trên máy 4 luồng, Linux (`N2A_PERF=1`): **129,6 s** (ngưỡng test 300 s). Số trên máy 8 luồng trở lên và Windows thật chưa có
- [x] Sửa tên mốc chương bị trống trong mọi `.mp4` (`-map_metadata -1` xoá luôn tên mốc; nay là `-map_metadata:g -1`), test kiểm tên trên đúng file `.mp4`. Video tạo trước bản sửa phải tạo lại mới có tên mốc (2026-12-16)
- [x] Test tốc độ (`N2A_PERF`) dùng tiếng giống giọng nói và nền giống mưa: âm sin thuần mã hoá chậm bất thường (480 s trên WSL 16 luồng). Ước lượng với ffmpeg 6.1.1 bản Windows chạy qua WSL trên i5-13400F, giọng giả lập, không ghi file: 4 giờ mất khoảng 174 s (2026-12-16)
- [ ] Nghe chỗ âm thanh nền quay vòng: đo được khoảng im 13 ms mỗi vòng (tiếng gốc của video: 16 ms). Nghe thấy rõ thì sửa
- [ ] Kiểm hiệu năng trên Windows thật, khi không có job nào khác: video khoảng 20 chương, rồi video 497 chương (mục tiêu 4 giờ ≤ 5 phút, 39 giờ ≤ 20 phút); ghi thời gian và CPU vào đây. **Chưa làm**: mới đo trên Linux 4 luồng
- [ ] Tua và nhảy mốc chương trên VLC, MPC-HC; nghe ở chỗ nối và chỗ quay vòng; nghe thử các chỗ nối đoạn tiếng (phút 10, 20, 30). **Chưa làm**

### Điều khiển việc tải truyện (2026-12-31)
Spec / plan: [spec](superpowers/specs/2026-12-31-dieu-khien-tai-truyen-design.md) · [plan](superpowers/plans/2026-12-31-dieu-khien-tai-truyen.md)
- [x] `PoliteClient`: mỗi yêu cầu thử lại 2 lần (5/15 giây; 429 chờ đúng `Retry-After` hoặc 30/60 giây, quá 120 giây thì không thử), chờ ngoài lượt của trang web, `SourceLimited` có giờ nên thử lại (2026-12-31)
- [x] `Source.openToc` / `TocReader`: đọc trang mục lục bất kỳ, ba nguồn đều đổi; truyenhh.com trả văn bản rỗng cho chương rỗng (2026-12-31)
- [x] Schema 17: `stories.paused/toc_next/toc_pages`, `check_wanted` 1/2, `settings.daily_check`, bảng `source_stops`; chương lỗi tạm thời cũ về `chua-tai` (2026-12-31)
- [x] Bộ lập lịch một luồng (chương đã chọn → kiểm tay → tải → tự kiểm → đồng bộ), dừng nguồn thay cho đếm 5 chương lỗi, mục lục nhớ trang dở (2026-12-31)
- [x] Tự kiểm mỗi ngày chỉ đọc phần cuối mục lục (`checkTail`, `planTailApply`); bỏ mốc 12 giờ và lượt quét 10 phút (2026-12-31)
- [x] Lưu truyện dùng lại thông tin vừa xem, không gọi lại trang (2026-12-31)
- [x] Lệnh `pauseStory`, `resumeFetch`, `downloadChapters`, `sourceStops`, `resumeSource`, `dailyChecks`; log `source-stop` và `wait` (2026-12-31)
- [x] Giao diện: dòng trạng thái có Dừng / Tiếp tục và lý do dừng, nút Tải nội dung, "Tải chương này", nhãn "Đang dừng" và nút "Tiếp tục kiểm tra" ở Thư viện, lỗi lưu truyện có Thử lại (2026-12-31)
- [x] E2e `scripts/e2e/flows/source-stop.mjs` (máy chủ giả `setLimit` trả 429); tài liệu cập nhật (2026-12-31)
- [ ] Xem giao diện trên Windows; tải một truyện dài thật trên truyenhh.com để xem số lần phải bấm Tiếp tục
- [x] Việc kế tiếp: proxy / đổi IP để tải truyện dài không bị chặn: xem mục dưới (2026-12-31)

### Giới hạn tải và proxy cho nguồn truyện (2026-12-31)
Spec / plan: [spec](superpowers/specs/2026-12-31-proxy-nguon-truyen-design.md) · [plan](superpowers/plans/2026-12-31-proxy-nguon-truyen.md) · [kế hoạch chạy thật](superpowers/plans/2026-12-31-proxy-nguon-truyen-chay-that.md)
- [x] Khoá mạng ngoài (`net-guard.ts`, `N2A_LOOPBACK_ONLY`): test và CI chỉ nối được loopback (2026-12-31)
- [x] Giới hạn tải mỗi nguồn (giây, phút, giờ, theo IP; mặc định 5 lượt/giây), lịch sử `source-history.json`, đề xuất khi bị chặn; `PoliteClient` hỏi `SourceGate` trước mỗi lượt, bỏ khoảng cách 1 giây và bảng chờ 5/15/30/60 giây (2026-12-31)
- [x] Dừng nguồn với loại mới (`broken`, `proxy`), lệnh giới hạn và đề xuất, thông báo hệ thống, log (2026-12-31)
- [x] Giao diện: thông báo dừng có đề xuất và ba nút, ô giới hạn trong Cài đặt, e2e IP nhà (2026-12-31)
- [x] `proxies.txt`, đường hầm HTTP/SOCKS5 qua `undici` (không dùng `ProxyAgent`), kiểm proxy, ba chế độ, pool, nối vào app (2026-12-31)
- [x] Mô phỏng tải hàng nghìn chương với trang và proxy giả (2026-12-31)
- [x] Cài đặt > Proxy: chế độ, danh sách, nhãn nguồn, Chọn proxy khác (2026-12-31)
- [x] E2e qua proxy giả (`source-limit.mjs`, `proxy-server.mjs`; bản đóng gói tải một chương qua proxy) và tài liệu (2026-12-31)
- [x] Script chạy thử `scripts/try-proxy-source.mjs`, chỉ thử với đồ giả (`scripts/e2e/flows/try-proxy.mjs`; 2026-12-31). Chưa chạy với proxy hay trang thật: xem kế hoạch chạy thật
- [x] [Kế hoạch chạy thật](superpowers/plans/2026-12-31-proxy-nguon-truyen-chay-that.md) trên máy người dùng: tải thật qua proxy đạt, người dùng duyệt merge (2027-01-02)
- [ ] Xem bằng mắt thông báo dừng, ô giới hạn và mục Proxy; kiểm trên Windows

### Tự cập nhật (2026-12-28)
- [x] Máy trạng thái `Updates`, nối `electron-updater`, dải báo bản mới và nút kiểm tra trong Cài đặt; `latest.yml` đi cùng bản phát hành; `installer-windows.mjs` thử cập nhật thật qua máy chủ cục bộ (spec `2026-12-28-tu-cap-nhat-design.md`)
- [x] Đã kiểm trên Windows ở job `installer` của PR #26 (2026-12-28): app cũ tự tải, cài và mở lại bản mới. Chưa thử với GitHub Releases thật. Bản 0.1.0 phải cài tay một lần

### Cài đặt chung (2027-01-02)
- [x] Khởi động n2a khi mở máy, thu nhỏ xuống khay khi đóng cửa sổ ([spec](superpowers/specs/2027-01-02-cai-dat-chung-design.md)); `installer-windows.mjs` kiểm mục khởi động khi cập nhật và khi gỡ
- [ ] Đăng nhập lại Windows thật: n2a chỉ hiện ở khay

### Giới hạn tốc độ TTS (2027-01-02)
- [x] Giới hạn số lượt gửi và số đoạn chạy cùng lúc theo từng provider TTS, chỉnh trong Cài đặt, hàng chờ tuân theo và báo trạng thái chờ ([spec](superpowers/specs/2027-01-02-gioi-han-tts-design.md)); e2e `scripts/e2e/flows/tts-limit.mjs`

### Sau này
- Tự thu thập proxy từ các trang danh sách (spec giới hạn tải và proxy để ngỏ, 2026-12-31).
- Đăng nhập tài khoản nguồn để đọc chương đã mua (không bao giờ tự tiêu xu).
- Thêm nguồn truyện khác (đã có truyenhh.com, 2026-12-28; metruyenchu.com.vn, 2026-12-30).
- Thêm provider TTS (FPT.AI, Vbee, ElevenLabs…).

## 5. Việc tồn đọng và chưa kiểm

Còn lại sau review 2026-12-04 (các đợt sửa 1–4 đã xử lý phần còn lại):
- [ ] Chưa kiểm trên Windows thật: đường dẫn dài, UNC. Khoá file và đổi tên đã được CI `windows-latest` kiểm một phần (lỗi dọn cache đếm trùng tìm ra ở đó, sửa trong PR #17).
- [ ] Hiệu năng với truyện hàng nghìn chương (quan trọng hơn từ khi có Discover: một truyện 2.000–3.600 chương).
- [ ] Unit test cho renderer (`*.tsx` 0%); hiện chỉ có `view.ts` và e2e.
- [x] Đưa e2e app vào CI: job `e2e-app` trong `ci.yml` ([ci-e2e-app.md](ci-e2e-app.md)) (2026-12-13, PR #17).
- [x] CB-07 (plugin chưa ghim trong `claude-code.yml`): đã xoá workflow, không còn gọi `@claude` trên GitHub (2026-12-16).
- [ ] Log vận hành trên Windows thật: mở thư mục log từ menu và từ Cài đặt; kết thúc app bằng Task Manager rồi mở lại, log có `previous-run-unclean`
- [ ] Ffmpeg mồ côi khi main bị kill; kéo thả file bằng chuột thật.

Để lại sau PR #18 (giai đoạn 5, đều là Minor):
- [ ] Xem bằng mắt màn hình truyện trên Electron thật: thanh khoảng chương (~960 px), nhãn `Tạo audio (N chương) (bỏ qua M đã có)`, thông báo sau khi tạo job, shift+click (kể cả sau khi đổi thứ tự hay xoá chương làm mốc; Chromium có thể bôi đen chữ), phím Space.
- [x] Xoá chương không bỏ id khỏi `selected` trên màn hình truyện (có từ trước). Đã sửa khi làm lại giao diện (`cd8fb9d`, `keptChapterIds`) (2026-12-14).
- [x] Job theo khoảng gọi `chapterStatus` từng chương mà không dùng chung `keys` (dựng lại provider, đọc lại `config.json` mỗi chương). Đã sửa trong giai đoạn 6a (2026-12-14).
- [ ] Test thư viện cũ chỉ phủ DB chế độ DELETE; thêm một case WAL.
- [ ] Race hai tiến trình ở bước khôi phục `.tmp-<id>.mp3`: tệ nhất là một cảnh báo, lần sync sau tự sửa.
- [ ] Dọn tên cũ: `videoOf`/`mp4` trong `data-safety.test.ts`, vài tên test trong `library.test.ts`, comment ở `settings-transfer.ts:34`, `Promise.all` thừa ở `jobs.test.ts:128`; `ffmpeg.test.ts` còn đòi encoder `aac`; `thiet-ke-he-thong.md` mục 7 còn dòng thừa từ CLI.

Để lại sau nguồn metruyenchu.com.vn ([spec](superpowers/specs/2026-12-30-nguon-metruyenchu-design.md), 2026-12-30):
- [ ] Watermark trong nội dung chương (`/tuyet-dau-mua`, chương 1, 6, 9). Trước mắt người dùng thêm được quy tắc cắt cho nguồn này trong app.
- [ ] Chữ bị chèn dấu chấm (`/tuyet-dau-mua`) hoặc `·` và ký tự ẩn U+200C (`/ta-lay-dao-qua-chung-truong-sinh`, chương 1, 47, 92).
- [ ] Chuỗi dài chương rỗng (`/hoa-son-tai-khoi`, từ chương 345): cân nhắc dừng sớm thay vì mở từng trang (khoảng 1.600 trang, 35–40 phút).
- [ ] Tìm nhiều trang kết quả (hiện chỉ đọc trang đầu).
- [ ] Chưa thử tải hàng trăm chương liên tục, nên chưa biết giới hạn của trang.

## 6. Nhật ký định hướng

| Ngày | Thay đổi |
|---|---|
| 2026-11-30 | Roadmap gốc: app Electron và CLI cho crawler; mỗi chương ra một video `.mp4`; bỏ bản Python |
| 2026-12-01 | Bỏ trình phát trong app (3b), nghe bằng trình phát ngoài. Thêm Azure, Google, OpenAI làm provider TTS dự phòng |
| 2026-12-03 | Thay Azure/Google/OpenAI bằng provider custom tương thích OpenAI (đọc, tạo ảnh, văn bản); thêm ảnh bìa AI |
| 2026-12-04 | Review tổng hợp, sửa trong 4 đợt; giữ cache giọng đọc; xuất/nhập cài đặt |
| 2026-12-13 | **Bỏ CLI và crawler.** Thêm tab Discover (nguồn webnovel.vn, chỉ chương miễn phí). Mỗi chương ra `.mp3` + `.srt`. Video ghép thành bước riêng. Không chuyển đổi thư viện cũ ([định hướng mới](superpowers/specs/2026-12-13-dinh-huong-moi-design.md)) |
| 2026-12-13 | Chia giai đoạn 6 thành 6a (đưa truyện vào thư viện) và 6b (chương mới, đồng bộ) |
| 2026-12-14 | Xong 6a: tab Discover, nguồn webnovel.vn (chỉ chương miễn phí), hàng chờ tải chương, schema 10 |
| 2026-12-14 | Xong 6b: kiểm tra chương mới, đồng bộ nội dung, nhãn "Khác nguồn" và "Không còn ở nguồn", schema 11 |
| 2026-12-14 | Làm lại giao diện ngoài kế hoạch (trang truyện phân trang, ngăn chương, Discover, Job, Cài đặt), merge cùng 6a trong PR #19. Bắt đầu spec 6b |
| 2026-12-14 | Chia giai đoạn 7 thành 7a (làm trọn đường tạo video) và 7b (nghe thử, đo trên Windows thật). Kho tài nguyên đổi thành `_assets/` để không trùng slug truyện |
| 2026-12-14 | Xong 7a: kho tài nguyên, hộp "Tạo video", job video trong hàng chờ, danh sách video đã tạo, schema 12 |
| 2026-12-16 | 6b (PR #20) và 7a (PR #21) đã merge. 7b làm xong phần code (nghe thử 30 giây, AAC `fast`); chờ kiểm tốc độ và VLC/MPC-HC trên Windows, chưa khẳng định đạt mục tiêu 5 phút |
| 2026-12-16 | Chuyển repo sang public: GitHub Actions trên repo private bị chặn vì thanh toán. Xoá workflow `claude-code.yml` vì plugin chưa ghim nằm cùng job với token ghi (CB-07); `Execute plan` gọi workflow của `plan-runner` (private) nên có thể không chạy được, chưa kiểm |
| 2026-12-24 | Đối chiếu roadmap với code. Chạy tay `CI` và `Installer` trên `main` (`ce23ef7`): xanh cả Linux, `windows-latest`, `e2e-app` và bộ cài. `test:network` qua, 6b không còn mục mở. Còn 3 mục kiểm bằng tay của 7b |
| 2026-12-28 | Thêm nguồn thứ hai truyenhh.com (đề xuất, tìm kiếm, mục lục nhiều trang, nội dung chương); tìm kiếm của nó bỏ qua `robots.txt` theo lựa chọn của người dùng ([spec](superpowers/specs/2026-12-28-nguon-truyenhh-design.md)) |
| 2026-12-29 | Làm sạch văn bản đợt 1 xong (lõi, schema 14, API, hộp "Làm sạch", e2e `clean`). Đo quét truyện lớn: 3.649 chương, mỗi chương khoảng 11.000 ký tự giả; lần quét đầu 27 s, lần hai (không còn gì để quét) 7 ms, khoảng chặn vòng lặp sự kiện dài nhất 17,8 ms (máy Linux 4 nhân, Xeon 6975P, 15 GB RAM; chưa đo trên Windows) |
| 2026-12-29 | Bố cục rộng ([spec](superpowers/specs/2026-12-29-bo-cuc-rong-design.md)): menu 15% ẩn được, trang trải hết chiều ngang, màn hình so sánh bản đọc thành một trang; chú thích lý do từng dòng, khung xung đột tại chỗ, gập đoạn, hoàn tác từng chỗ sửa tay (e2e `speech`, `layout`) |
| 2026-12-29 | 8.4 Cấu hình chung cho normalize xong phần code (schema 15, Cài đặt > Chuẩn hoá văn bản, tab Quy tắc của truyện, e2e `text-config`). Đo lại quét truyện 3.649 chương, mỗi chương khoảng 11.000 ký tự giả (có dòng `...`, dòng `Hắn nói:`, số `%`), cùng máy Linux 4 nhân Xeon 6975P, 15 GB RAM: `main` (`2360080`) quét đầu 10,5 s, chặn dài nhất 7,3 ms; nhánh này mặc định 10,6 s / 7,4 ms, thêm 20 quy tắc "thay" ở Chung 11,6 s / 14,1 ms, tắt `dots` 13,2 s / 5,3 ms; lần quét thứ hai 7–30 ms. Mốc cũ 27 s / 17,8 ms đo với văn bản giả khác nên không so trực tiếp được; so với `main` đo lại thì mặc định không chậm hơn |
| 2026-12-30 | Thêm nguồn metruyenchu.com.vn (đề xuất, tìm kiếm, mục lục nhiều trang, nội dung chương). Chương mới nhất của mỗi truyện đòi mã nên luôn bị khoá, n2a không lấy mã; chương trang để trống thành lỗi tải và tải tiếp ([spec](superpowers/specs/2026-12-30-nguon-metruyenchu-design.md)) |
| 2026-12-30 | 8.3 AI đề xuất quy tắc xong phần code ([spec](superpowers/specs/2026-12-30-ai-de-xuat-quy-tac-design.md); schema 16, tab "AI đề xuất" trong hộp Làm sạch, e2e `proposals`). Đo `findCandidates` trên truyện 3.649 chương, mỗi chương khoảng 11.000 ký tự giả (tên nước ngoài, `HP`, `%`, dòng `...`, `Hắn nói:`, một dòng lặp ở mọi chương), máy Linux 4 nhân Xeon 8370C, 15 GB RAM: bản đầu 34,4 s (quá mốc 30 s), sau khi nhớ kết quả kiểm âm tiết và kiểm nhanh chữ ASCII còn 18,1 s; chặn vòng lặp sự kiện dài nhất 22,2 ms (lần đầu, các lần sau 5,6–7,5 ms); bộ nhớ heap tăng tối đa 54 MB. Cùng máy, quét quy tắc (`scanStale`) lần đầu 16,0 s, nên máy này chậm hơn máy đo 8.4 (10,6 s) khoảng 1,5 lần. Chưa đo trên Windows |
| 2026-12-31 | Cài đặt: "Tất cả cài đặt" hiện đủ các mục, chọn một mục thì chỉ hiện mục đó ([spec](superpowers/specs/2026-12-31-cai-dat-theo-muc-design.md)) |
| 2026-12-31 | Điều khiển việc tải truyện xong phần code ([spec](superpowers/specs/2026-12-31-dieu-khien-tai-truyen-design.md), schema 17): trang giới hạn lượt tải (truyenhh.com chặn theo IP, chờ 1–8 phút) thì thử lại 2 lần rồi dừng nguồn, chờ người dùng bấm Tiếp tục; Dừng / Tiếp tục theo truyện, Tải nội dung chương đã chọn, tự kiểm mỗi ngày một lần chỉ đọc phần cuối mục lục. Việc kế tiếp: proxy / đổi IP |
| 2026-12-31 | Giới hạn tải và proxy cho nguồn truyện xong phần code chạy với trang và proxy giả ([spec](superpowers/specs/2026-12-31-proxy-nguon-truyen-design.md)): bỏ khoảng cách cứng 1 giây, mỗi nguồn có giới hạn theo giây/phút/giờ do người dùng đặt (mặc định 5 lượt/giây), lỗi thì thử lại ngay rồi dừng và đề xuất, nguồn có thể đi qua `proxies.txt` theo ba chế độ. Spec định hướng đổi mục Không làm: được đổi IP qua proxy khi người dùng bật cho nguồn đó. Chưa thử với proxy hay trang thật |

## 7. Tài liệu

| Tài liệu | Nội dung |
|---|---|
| [nghiep-vu.md](nghiep-vu.md) | Quy tắc nghiệp vụ chuyển thể: làm sạch văn bản, chia đoạn, thử lại, kiểm độ phủ, cache |
| [thiet-ke-he-thong.md](thiet-ke-he-thong.md) | Kiến trúc, bản đồ module, quyết định kỹ thuật của code hiện tại |
| [ci-workflow-changes.md](ci-workflow-changes.md) · [ci-e2e-app.md](ci-e2e-app.md) · [ci-installer.md](ci-installer.md) | Thay đổi workflow CI phải làm tay (bot không sửa được `.github/workflows/`) |
| [superpowers/specs/](superpowers/specs/) | Spec của từng tính năng còn chạy, và thiết kế định hướng mới |
| `superpowers/plans/` | Plan của giai đoạn đang làm (plan đã chạy xong được xoá; xem lịch sử git) |

Spec còn giữ:
- [Định hướng mới 2026-12-13](superpowers/specs/2026-12-13-dinh-huong-moi-design.md): thiết kế các giai đoạn 4–7.
- [Giai đoạn 1b](superpowers/specs/2026-11-30-n2a-phase-1b-design.md): phụ đề, ghi cặp file kết quả.
- [Giai đoạn 2](superpowers/specs/2026-11-30-n2a-phase-2-design.md): thư viện, job, trạng thái chương.
- [Giai đoạn 3a](superpowers/specs/2026-11-30-n2a-phase-3a-design.md): app quản lý thư viện.
- [Giai đoạn 3c](superpowers/specs/2026-11-30-n2a-phase-3c-design.md): bộ cài, khay hệ thống.
- [Giao diện phong cách A](superpowers/specs/2026-12-01-giao-dien-phong-cach-a-design.md).
- [Provider custom](superpowers/specs/2026-12-03-provider-custom-design.md) · [Ảnh bìa AI](superpowers/specs/2026-12-03-anh-bia-ai-design.md) · [Nối ảnh bìa với provider custom](superpowers/specs/2026-12-03-noi-anh-bia-provider-custom-design.md).
- [Xuất/nhập cài đặt](superpowers/specs/2026-12-04-import-export-settings-design.md) · [Giữ cache giọng đọc](superpowers/specs/2026-12-04-file-tam-giu-lai-design.md) · [Popup sửa truyện](superpowers/specs/2026-12-04-sua-truyen-preview-va-nen-design.md) (phần nền video đã bỏ ở giai đoạn 5).
- [Giai đoạn 4](superpowers/specs/2026-12-13-giai-doan-4-bo-cli-design.md): bỏ CLI.
- [Giai đoạn 5](superpowers/specs/2026-12-13-giai-doan-5-audio-theo-chuong-design.md): audio `.mp3` + `.srt` theo chương, schema 9, khoảng chương.
- [Giai đoạn 6a](superpowers/specs/2026-12-13-giai-doan-6a-discover-design.md): Discover, nguồn webnovel.vn, hàng chờ tải chương, schema 10.
- [Làm lại giao diện](superpowers/specs/2026-12-14-lam-lai-giao-dien-design.md): trang truyện phân trang, ngăn chương, Discover, Job, Cài đặt (kèm hai bản xem trước `.html`).
- [Giai đoạn 7](superpowers/specs/2026-12-14-giai-doan-7-video-ghep-design.md): video ghép, kho `_assets/`, job video, schema 12.
- [Nguồn truyenhh.com](superpowers/specs/2026-12-28-nguon-truyenhh-design.md): nguồn thứ hai, ngoại lệ `robots.txt` cho tìm kiếm.
- [Nguồn metruyenchu.com.vn](superpowers/specs/2026-12-30-nguon-metruyenchu-design.md): nguồn thứ ba, chương cuối bị khoá, chương rỗng thành lỗi tải.
- [Bản gửi TTS](superpowers/specs/2026-12-28-ban-doc-tts-design.md): chuẩn hoá trước khi đọc, so sánh và sửa tay, schema 13 (2026-12-28).
- [Log vận hành](superpowers/specs/2026-12-28-log-van-hanh-design.md): file log cục bộ để tra crash và lỗi.
- [Làm sạch văn bản](superpowers/specs/2026-12-29-lam-sach-van-ban-design.md): quy tắc ba cấp, watermark, chữ che, danh sách duyệt, schema 14 (đợt 1; đợt 2 là Khoảng nghỉ, đợt 3 là AI đề xuất quy tắc).
- [Khoảng nghỉ](superpowers/specs/2026-12-29-khoang-nghi-design.md): rút khoảng im trong audio, ba mức theo provider TTS (đợt 2).
- [Bố cục rộng](superpowers/specs/2026-12-29-bo-cuc-rong-design.md): menu ẩn được, trang rộng, so sánh bản đọc thành trang, chú thích lý do.
- [Cấu hình chung cho normalize](superpowers/specs/2026-12-29-cau-hinh-chung-normalize-design.md): cấp Chung, năm công tắc cách đọc, kế thừa, ghi đè và tắt theo truyện, schema 15 (8.4).
- [Điều khiển việc tải truyện](superpowers/specs/2026-12-31-dieu-khien-tai-truyen-design.md): dừng gọn khi trang giới hạn, Dừng / Tiếp tục, Tải nội dung, tự kiểm mỗi ngày đọc phần cuối mục lục, schema 17.
- [AI đề xuất quy tắc](superpowers/specs/2026-12-30-ai-de-xuat-quy-tac-design.md): app gom cụm đáng ngờ trên máy, AI trả lời theo số, người dùng duyệt rồi thêm thành quy tắc riêng của truyện, schema 16 (8.3).

Tài liệu đã xoá ngày 2026-12-13 (vẫn còn trong lịch sử git): roadmap gốc (nội dung còn hiệu lực đã chuyển vào đây), spec MVP Python, các giai đoạn 0, 1a, 3b, spec bỏ trình phát, spec nhiều provider TTS, spec các đợt sửa 1–4, mọi plan đã chạy, review 2026-12-04, `cli-json.md`.
