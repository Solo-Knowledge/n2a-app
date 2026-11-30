# n2a — Giai đoạn 3c: Bộ cài Windows và dùng hằng ngày

Ngày: 2026-11-30
Liên quan: [Roadmap](2026-11-30-n2a-roadmap-design.md) (mục 5.6, 5.7, 5.8) · Trước: [3b](2026-11-30-n2a-phase-3b-design.md)

Ký hiệu như [giai đoạn 0](2026-11-30-n2a-phase-0-design.md).

## 1. Mục đích

Cài n2a như một app Windows bình thường: một bộ cài tải từ CI, cài xong có app trong Start menu, có lệnh `n2a` trong terminal (cho crawler), app chạy nền ở khay hệ thống. Từ đây người dùng không cần WSL, Node hay gói zip để dùng n2a.

## 2. Phạm vi

**Làm**
- Bộ cài Windows build trên CI, lưu thành artifact.
- Đóng gói `ffmpeg.exe`/`ffprobe.exe` và ảnh mặc định vào app.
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
- Phiên bản app lấy từ `package.json`. `n2a --version` và cửa sổ "Giới thiệu" cùng in ra phiên bản đó, kèm commit.
- Cài đè bản mới lên bản cũ không làm mất cấu hình hay thư viện. Schema DB tự nâng (giai đoạn 2).

### 3.2 CLI trong bộ cài *(quyết định của Claude)*

- `n2a.exe` của Electron là app GUI nên không in ra terminal được (roadmap 5.6). Cách đề xuất, giống VS Code (lệnh `code`): thư mục `bin\` chứa `n2a.cmd`, đặt `ELECTRON_RUN_AS_NODE=1` rồi gọi `n2a.exe` với file CLI đã gộp trong `resources`. Như vậy CLI dùng chính Node bên trong Electron, không cần cài Node riêng.
- Bộ cài thêm `bin\` vào `PATH` của người dùng; gỡ cài đặt thì bỏ ra.
- Lệnh vẫn tên là `n2a` (roadmap gợi ý `n2a-cli`; dùng `n2a` cho ngắn, vì app GUI không chiếm tên này trong `PATH`).
- CLI tìm `ffmpeg` đi kèm trong thư mục cài đặt. Trong bản đóng gói, `ffmpeg.exe` phải nằm ngoài `asar` (`asarUnpack` hoặc `extraResources`).
- Rủi ro tiếng Việt trong tham số qua `.cmd` (giai đoạn 2, mục 6) phải được test lại với bản cài thật. Nếu hỏng thì thay `n2a.cmd` bằng một `.exe` launcher nhỏ, kiểu console, gọi tới Electron. Người xây dựng tự chọn cách.
- Gọi từ WSL: `n2a.cmd …` (hoặc `cmd.exe /c n2a …`) qua interop, văn bản truyền qua stdin. Ghi cách gọi này vào README cho crawler.

### 3.3 Khay hệ thống và một bản app

- Bấm nút đóng cửa sổ thì **ẩn xuống khay**. Hàng đợi và trình phát vẫn chạy *(quyết định của Claude)*. Lần đầu ẩn thì có một thông báo ngắn "n2a vẫn chạy ở khay".
- Menu khay gồm: Mở n2a; Tạm dừng/Tiếp tục hàng đợi; Phát/Dừng; Thoát. Tooltip hiện việc đang làm (ví dụ "Truyện A · Chương 13 · đoạn 7/18").
- **Thoát** thì dừng worker sạch (như Ctrl+C ở CLI: chương đang làm trở về `cho`), lưu vị trí nghe, nhả khoá.
- Chỉ cho chạy một bản (`requestSingleInstanceLock`): mở app lần hai thì hiện cửa sổ của bản đang chạy.

### 3.4 Gỡ cài đặt

Gỡ app và bỏ `PATH`. **Không** xoá thư mục thư viện. Cũng không xoá cấu hình người dùng, trừ khi người dùng chọn xoá trong trình gỡ.

## 4. Điều kiện hoàn thành

1. CI tạo được artifact bộ cài trên `windows-latest`. Merge vào `main` thì phải chờ CI Windows xanh (roadmap 5.8).
2. Trên máy Windows của người dùng (không có Node, không có ffmpeg trong `PATH`), cài từ artifact CI, không cần quyền admin. Mở app từ Start menu và dùng được thư viện đã có từ giai đoạn trước.
3. Mở một terminal **mới** (cmd và PowerShell): `n2a --version` in ra phiên bản; `n2a status --json` in ra JSON UTF-8 đúng; `n2a chapter add <slug> - --title "Chương 5: Tiếng Việt có dấu"` nhận văn bản từ stdin, và tiêu đề hiện đúng dấu trong app.
4. Từ WSL, một script giả lập crawler thêm chương qua `n2a.cmd` (stdin): chương mới hiện trong app đang mở và được tạo video.
5. Đóng cửa sổ thì app vẫn ở khay, hàng đợi vẫn chạy, nhạc vẫn kêu. **Thoát** từ khay thì dừng sạch. Mở lại thì làm tiếp từ cache. Mở app lần hai thì không sinh bản thứ hai.
6. Cài đè bản mới hơn: thư viện, vị trí nghe và cấu hình còn nguyên. Gỡ cài đặt: `n2a` không còn trong `PATH`, thư mục thư viện còn nguyên.
7. **Dùng thật:** người dùng dùng app hằng ngày ít nhất 3 ngày liên tục (thêm chương, để chạy nền, nghe), không phải quay lại CLI trong WSL hay gói zip. Các lỗi gặp phải được sửa hoặc ghi thành việc cần làm.
8. README viết lại cho người dùng cuối: cài, chọn thư viện, dùng CLI, gọi từ crawler/WSL.

## 5. Để lại cho người xây dựng

Cấu hình electron-builder chi tiết, icon app, cách thêm `PATH` (NSIS include hay script), nội dung thông báo khay.
