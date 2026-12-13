# n2a — Giai đoạn 3c: Bộ cài Windows và dùng hằng ngày

Ngày: 2026-11-30
Liên quan: [Roadmap](2026-11-30-n2a-roadmap-design.md) (mục 5.6, 5.7, 5.8) · Trước: [3b](2026-11-30-n2a-phase-3b-design.md)

> **[2026-12-13]** CLI bị bỏ: launcher `bin\n2a.exe`, `PATH` và điều kiện hoàn thành 3, 4, 4b không còn; điều kiện 6 bỏ phần `PATH`; README bỏ phần CLI/WSL/zip. Các điều kiện 1, 2, 5–8 còn lại là giai đoạn 3c' trong [định hướng mới 2026-12-13](2026-12-13-dinh-huong-moi-design.md), mục 5.1 và 7.

Ký hiệu như [giai đoạn 2](2026-11-30-n2a-phase-2-design.md).

## 1. Mục đích

Cài n2a như một app Windows bình thường: một bộ cài tải từ CI, cài xong có app trong Start menu, có lệnh `n2a` trong terminal (cho crawler), app chạy nền ở khay hệ thống. Từ đây người dùng không cần WSL, Node hay gói zip để dùng n2a.

## 2. Phạm vi

**Làm**
- Bộ cài Windows build trên CI, lưu thành artifact.
- Đóng gói `ffmpeg.exe`/`ffprobe.exe` và file font vẽ thumbnail tự tạo (giai đoạn 2, mục 3.3) vào app. Không đóng gói ảnh nền mặc định: `n2a convert` không có `--image` vẫn dựng nền bằng ffmpeg như giai đoạn 1b.
- CLI đi kèm bộ cài, được thêm vào `PATH`, in ra terminal bình thường.
- Khay hệ thống, chỉ cho chạy một bản app.
- Gỡ cài đặt sạch, giữ nguyên thư viện của người dùng.

**Không làm** (roadmap 5.8)
- Ký số. Chấp nhận cảnh báo SmartScreen.
- Tự cập nhật. Bản mới thì tải bộ cài mới về cài đè.
- Tự bật cùng Windows (không bắt buộc; thêm sau nếu muốn).
- Bản macOS/Linux.

## 3. Thiết kế

### 3.1 Bộ cài *(quyết định của Claude)*

- electron-builder, target NSIS, **cài theo người dùng** vào `%LOCALAPPDATA%\Programs\n2a`, không cần quyền admin. Có lối tắt ở Start menu, tuỳ chọn có lối tắt trên desktop.
- CI build bộ cài trên `windows-latest` mỗi lần push vào `main`, và khi chạy tay. Bộ cài lưu thành artifact, tên có số phiên bản và commit ngắn.
- **Số phiên bản** *(người dùng đồng ý)*: `package.json` giữ phần `major.minor`, người dùng tự tăng khi muốn. Phần cuối là số lần chạy CI, ví dụ `0.3.57`. Mỗi bộ cài có số riêng. `n2a --version` và cửa sổ "Giới thiệu" cùng in ra phiên bản đó, kèm commit.
- Cài một bản **cũ hơn** đè lên thì bản đó từ chối mở thư viện đã được nâng schema (giai đoạn 2, mục 3.1), không làm hỏng dữ liệu.
- Cài đè bản mới lên bản cũ không làm mất cấu hình hay thư viện. Schema DB tự nâng (giai đoạn 2).

### 3.2 CLI trong bộ cài *(quyết định của Claude)*

**Vì sao cần launcher.** `n2a.exe` của Electron là app GUI (roadmap 5.6). Gọi nó từ terminal thì terminal không chờ, không có stdout, không có mã thoát, và lần gọi còn bị `requestSingleInstanceLock` chuyển sang cửa sổ đang mở. VS Code gặp đúng vấn đề này và dùng `bin\code.cmd`. Nhưng `.cmd` bị `cmd.exe` diễn giải nên có ba tật:
- tham số chứa `% & ^ !` hoặc chữ có dấu có thể hỏng;
- sau Ctrl+C, cmd hỏi "Terminate batch job (Y/N)?";
- từ WSL không gọi thẳng được, phải qua `cmd.exe /c`.

Vì vậy CLI dùng một **launcher console nhỏ** thay cho `.cmd`.

**Bố cục:**

```
%LOCALAPPDATA%\Programs\n2a\
  n2a.exe                  app Electron (GUI), không nằm trong PATH; Start menu trỏ vào đây
  resources\cli.js         bundle CLI
  bin\n2a.exe              launcher console; chỉ thư mục bin\ được thêm vào PATH
```

Gõ `n2a …` trong cmd, PowerShell, hay `n2a.exe …` từ WSL đều gọi tới launcher. App giữ nguyên tên `n2a.exe` và không bị gọi nhầm, vì nó không nằm trong `PATH`.

**Launcher** chỉ làm những việc sau:
1. Tìm `..\n2a.exe` và `..\resources\cli.js` theo vị trí của chính nó.
2. Chạy `n2a.exe cli.js <tham số>` với `ELECTRON_RUN_AS_NODE=1`, truyền nguyên tham số Unicode. Như vậy CLI dùng chính Node bên trong Electron, không cần cài Node riêng.
3. Cho tiến trình con dùng chung stdin, stdout và stderr.
4. Bỏ qua Ctrl+C ở launcher, để tiến trình con (cùng nhóm console) tự xử lý và trả 130.
5. Chờ tiến trình con kết thúc và trả lại **đúng mã thoát** của nó. Không tìm thấy `n2a.exe` hoặc `cli.js` thì in lỗi rõ ràng và trả mã 2.

Gõ `n2a` không có tham số thì in hướng dẫn của CLI, không mở app.

**Ngôn ngữ của launcher:** Go *(quyết định của Claude)*. Lý do: build được bản Windows ngay trong WSL (`GOOS=windows`), ra một file duy nhất, không cần công cụ của Windows. Mã nguồn đặt trong repo (ví dụ `tools/launcher/`) và được build trên CI cùng bộ cài.

**Fuse `runAsNode` phải được giữ bật.** Electron khuyến nghị tắt fuse này để chặn việc mượn app chạy code Node tuỳ ý, nhưng CLI phụ thuộc vào nó. Với app cá nhân, không ký số, đánh đổi này chấp nhận được. Các fuse khác người xây dựng tự chọn. Nếu cấu hình bộ cài lỡ tắt fuse này thì test ở điều kiện 3 phải đỏ.

**Các điểm khác:**
- Bộ cài thêm `bin\` vào `PATH` của người dùng; gỡ cài đặt thì bỏ ra.
- Lệnh tên là `n2a` (roadmap gợi ý `n2a-cli`; dùng `n2a` cho ngắn).
- CLI và app tìm ffmpeg theo thứ tự của giai đoạn 2 (mục 3.10): `N2A_FFMPEG` → bản đi kèm trong thư mục cài đặt → `PATH`. Trong bản đóng gói, `ffmpeg.exe`, `ffprobe.exe` và file font phải nằm ngoài `asar` (`asarUnpack` hoặc `extraResources`).
- Gói zip của giai đoạn 1a–2 vẫn dùng `n2a.cmd` + Node cài sẵn, vì đó chỉ là bản chạy thử.
- Gọi từ WSL: `n2a.exe …` qua interop (Windows `PATH` được nối vào WSL theo mặc định), văn bản truyền qua stdin. CLI **không** tự đổi đường dẫn Linux sang Windows. Tham số là file (ví dụ `--thumbnail`) phải được đổi bằng `wslpath -w` trước khi truyền *(người dùng đồng ý)*. Ghi cách gọi này vào README cho crawler.
- **Chuyển từ gói zip sang bộ cài** *(người dùng đồng ý)*: README có mục nhắc bỏ thư mục gói zip khỏi `PATH`, để `n2a` trỏ đúng tới launcher. Bộ cài không tự dò hay sửa `PATH` cũ.

*Các cách đã cân nhắc và loại:* giữ `n2a.cmd` (ba tật ở trên); một exe dùng cho cả hai chế độ bằng `consoleAllocationPolicy` (chỉ chạy trên Windows 11 24H2 trở lên, phải sửa binary của Electron); `AttachConsole` (terminal không chờ, mất stdin); CLI là exe Node SEA riêng (nặng thêm khoảng 80 MB, có hai bản Node).

### 3.3 Khay hệ thống và một bản app

- Bấm nút đóng cửa sổ thì **ẩn xuống khay**. Hàng đợi vẫn chạy *(quyết định của Claude)*. Lần đầu ẩn thì có một thông báo ngắn "n2a vẫn chạy ở khay".
- Menu khay gồm: Mở n2a; Tạm dừng/Tiếp tục hàng đợi; Thoát. (Mục Phát/Dừng đã bỏ cùng trình phát, xem [2026-12-01-bo-trinh-phat-design.md](2026-12-01-bo-trinh-phat-design.md).) Tooltip hiện việc đang làm (ví dụ "Truyện A · Chương 13 · đoạn 7/18").
- Tạm dừng/Tiếp tục ở khay dùng chung trạng thái tạm dừng của hàng chờ (giai đoạn 2, mục 3.7): dừng ngay, được nhớ khi mở lại.
- **Thoát** thì dừng worker sạch (như Ctrl+C ở CLI: chương đang làm trở về `cho`, job giữ đầu hàng chờ), nhả khoá.
- **Tắt máy hoặc đăng xuất Windows** *(người dùng đồng ý)*: app bắt sự kiện kết thúc phiên và dừng sạch như **Thoát**. Nếu không kịp, lần mở sau lấy khoá ngay vì tiến trình cũ đã chết (giai đoạn 2, mục 3.7).
- Chỉ cho chạy một bản (`requestSingleInstanceLock`): mở app lần hai thì hiện cửa sổ của bản đang chạy.

### 3.4 Gỡ cài đặt

Gỡ app và bỏ `PATH`. **Không** xoá thư mục thư viện. Cũng không xoá cấu hình người dùng, trừ khi người dùng chọn xoá trong trình gỡ.

## 4. Điều kiện hoàn thành

1. CI tạo được artifact bộ cài trên `windows-latest`. Merge vào `main` thì phải chờ CI Windows xanh (roadmap 5.8).
2. Trên máy Windows của người dùng (không có Node, không có ffmpeg trong `PATH`), cài từ artifact CI, không cần quyền admin. Mở app từ Start menu và dùng được thư viện đã có từ giai đoạn trước.
3. Mở một terminal **mới** (cmd và PowerShell), với app **đang mở**:
   - `n2a --version` in ra phiên bản;
   - `n2a status --json` in ra JSON UTF-8 đúng;
   - `n2a chapter add <slug> - --title "Chương 5: 100% sức mạnh & ^bí! ẩn"` nhận văn bản từ stdin, và tiêu đề hiện đúng từng ký tự trong app;
   - lệnh không mở thêm cửa sổ app nào.

   Có test tự động trên CI Windows cho launcher: tham số chứa `% & ^ !` và chữ có dấu đi nguyên vẹn, stdin tới được CLI, mã thoát 0/1/2/3 được trả lại đúng.
4. Từ WSL, một script giả lập crawler gọi thẳng `n2a.exe chapter add …` (stdin), không qua `cmd.exe`: chương mới hiện trong app đang mở và được tạo video. Script đọc được JSON ở stdout và mã thoát.
4b. Bấm Ctrl+C khi `n2a run` đang chạy trong cmd: không có hộp thoại "Terminate batch job", mã thoát là 130, và chạy lại thì làm tiếp từ cache.
5. Đóng cửa sổ thì app vẫn ở khay, hàng chờ vẫn chạy. **Thoát** từ khay thì dừng sạch. Mở lại thì làm tiếp từ cache. Khởi động lại Windows trong lúc đang chuyển thể: mở lại app thì app lấy khoá ngay và làm tiếp từ cache. Mở app lần hai thì không sinh bản thứ hai.
6. Cài đè bản mới hơn: thư viện, job và cấu hình còn nguyên. Hai bộ cài liên tiếp từ CI có số phiên bản khác nhau. Gỡ cài đặt: `n2a` không còn trong `PATH`, thư mục thư viện còn nguyên.
7. **Dùng thật:** người dùng dùng app hằng ngày ít nhất 3 ngày liên tục (thêm chương, để chạy nền, nghe), không phải quay lại CLI trong WSL hay gói zip. Các lỗi gặp phải được sửa hoặc ghi thành việc cần làm.
8. README viết lại cho người dùng cuối: cài, chọn thư viện, dùng CLI, gọi từ crawler/WSL (gồm `wslpath -w`), chuyển từ gói zip sang bộ cài, thêm ngoại lệ Windows Defender nếu bị báo nhầm.

## 5. Rủi ro

- **Antivirus báo nhầm launcher** *(người dùng đồng ý)*: file exe viết bằng Go, không ký số, đôi khi bị Windows Defender báo nhầm. Chấp nhận rủi ro; README hướng dẫn thêm ngoại lệ cho thư mục cài đặt. Nếu thực tế bị báo nhầm thường xuyên thì viết lại launcher bằng C (khoảng 100 dòng).

## 6. Để lại cho người xây dựng

Cấu hình electron-builder chi tiết, icon app, cách thêm `PATH` (NSIS include hay script), nội dung thông báo khay, cách tổ chức mã nguồn và test của launcher.
