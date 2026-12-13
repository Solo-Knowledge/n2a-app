# n2a — chuyển tiểu thuyết thành audio

Công cụ chuyển một file `.txt` tiếng Việt (UTF-8) thành một video đọc truyện: file `.mp4` (audio kèm ảnh) và file phụ đề `.srt` đặt cạnh, bằng giọng đọc miễn phí của Microsoft Edge (hoặc một gateway tương thích OpenAI bạn tự khai báo trong app, ví dụ `http://localhost:20128/v1`). Gồm một lệnh dòng lệnh và (sau này) một ứng dụng desktop (Electron).

**Trạng thái:** xem [roadmap và tiến độ](docs/ROADMAP.md). Giai đoạn 3c (bộ cài Windows, khay hệ thống) đã được viết nhưng chưa kiểm trên máy Windows thật. **Định hướng mới (2026-12-13):** bỏ CLI, thêm tab Discover, mỗi chương ra `.mp3` + `.srt`, video ghép thành bước riêng; các phần về lệnh `n2a` bên dưới sẽ bị bỏ ở giai đoạn 4. Bản Python cũ nằm ở nhánh `backup`.

**Nghe truyện:** n2a không có trình phát riêng. Ở màn hình truyện, bấm **Mở thư mục video** để mở thư mục `out/` của truyện rồi mở các file `.mp4` bằng trình phát bạn thích (VLC, MPC-HC…). Phụ đề `.srt` cùng tên nằm ngay cạnh, nên trình phát tự nạp.

## Cài đặt (Windows)

1. Tải `n2a-setup-<phiên bản>-<commit>.exe` từ artifact `n2a-installer` của lần chạy CI mới nhất (tab Actions → workflow `Installer`; workflow này chưa bật cho tới khi `.github/workflows/installer.yml` được thêm, xem `docs/ci-installer.md`).
2. Chạy file đó. Không cần quyền admin; n2a cài vào `%LOCALAPPDATA%\Programs\n2a`, có lối tắt ở Start menu (và desktop). Windows SmartScreen có thể cảnh báo vì bộ cài chưa được ký: "More info → Run anyway".
3. Mở n2a từ Start menu, chọn thư mục thư viện (hoặc dùng thư viện cũ). Không cần cài Node hay ffmpeg.

Cài đè bản mới lên bản cũ không làm mất thư viện hay cấu hình. Gỡ cài đặt (Settings → Apps) bỏ `n2a` khỏi `PATH` và **không bao giờ** xoá thư mục thư viện; trình gỡ chỉ hỏi có xoá cấu hình (`%APPDATA%\n2a`) hay không.

**Khay hệ thống.** Đóng cửa sổ thì n2a ẩn xuống khay: hàng chờ vẫn chạy. Bấm phải vào biểu tượng khay: Mở n2a · Tạm dừng/Tiếp tục hàng chờ · Thoát. **Thoát** dừng sạch (chương đang làm quay về hàng chờ, lần sau làm tiếp từ cache). Tắt máy hoặc đăng xuất cũng dừng sạch. Chỉ chạy được một bản n2a; mở lần hai thì hiện cửa sổ đang chạy.

**Windows Defender báo nhầm.** Launcher `bin\n2a.exe` viết bằng Go và chưa ký số nên đôi khi bị báo nhầm. Thêm ngoại lệ cho thư mục cài đặt: Windows Security → Virus & threat protection → Manage settings → Exclusions → thêm `%LOCALAPPDATA%\Programs\n2a`.

## Lệnh `n2a` trong terminal

Sau khi cài, mở một terminal **mới** (cmd hoặc PowerShell) là gõ được `n2a` (kể cả khi app đang mở; lệnh không mở thêm cửa sổ):

```bat
n2a --version
n2a status --json
type chuong5.txt | n2a chapter add dau-pha-thuong-khung - --title "Chương 5"
```

Lệnh `n2a` là launcher `bin\n2a.exe` trong thư mục cài đặt: nó chạy CLI bằng Node có sẵn trong app, chờ xong rồi trả đúng mã thoát (Ctrl+C trả 130, không có hộp thoại "Terminate batch job").

### Gọi từ crawler / WSL

Trong WSL, Windows `PATH` được nối vào sẵn, nên gọi thẳng `n2a.exe` (không qua `cmd.exe`), văn bản đi qua stdin:

```bash
cat chuong5.txt | n2a.exe chapter add dau-pha-thuong-khung - --title "Chương 5" --json
echo "mã thoát: $?"
```

CLI **không** tự đổi đường dẫn Linux sang Windows. Tham số là file phải đổi bằng `wslpath -w` trước khi truyền:

```bash
n2a.exe chapter add dau-pha-thuong-khung - --thumbnail "$(wslpath -w ~/bia/ch5.png)" < chuong5.txt
```

### Chuyển từ gói zip sang bộ cài

Gói zip cũ (`n2a-windows`) chỉ là bản chạy thử. Nếu bạn đã thêm thư mục giải nén vào `PATH`, hãy **bỏ nó khỏi `PATH`** (Windows: tìm "Edit environment variables for your account" → `Path`), để `n2a` trỏ đúng vào launcher của bộ cài. Bộ cài không tự sửa `PATH` cũ.

## Dùng thử bản zip (không cài)

1. Tải artifact `n2a-windows` từ trang chạy CI (tab Actions → job `check (windows-latest)` → Artifacts) rồi giải nén.
2. Trong `cmd` hoặc PowerShell, ở thư mục vừa giải nén:

```bat
n2a.exe convert "C:\Truyện\chương 1.txt"
n2a.exe voices
```

`n2a.exe` đã chứa sẵn Node; `ffmpeg.exe` và `ffprobe.exe` phải nằm cạnh nó.

## Cách dùng

```bash
n2a convert truyen.txt                      # → truyen.mp4 + truyen.srt
n2a convert truyen.txt -o out/chuong1.mp4 --image bia.jpg --voice vi-VN-NamMinhNeural --rate 1.2
n2a voices --lang vi                        # mọi provider, mỗi dòng: provider, id, giới tính, tên (thêm --json để máy đọc)
```

| Tuỳ chọn | Ý nghĩa |
|---|---|
| `-o, --output` | File `.mp4` kết quả (mặc định: cùng tên file vào, đuôi `.mp4`); file `.srt` cùng tên gốc nằm cạnh |
| `--image` | Ảnh JPG, PNG hoặc GIF làm hình video, 1280×720 (mặc định: nền tối). GIF được lặp suốt video |
| `--provider` | Dịch vụ đọc: `edge` (mặc định) hoặc id provider custom (`c-…`, khai báo trong app ở Cài đặt › Provider đọc; `n2a voices` liệt kê id và giọng) |
| `--voice` | Giọng đọc (mặc định `vi-VN-HoaiMyNeural`; với provider custom là giọng đã khai báo, hoặc `*` = giọng mặc định của model) |
| `--rate` | Hệ số tốc độ (1.0 = bình thường) |
| `--concurrency` | Số lượt gửi cùng lúc (mặc định 2) |
| `--keep-work` | Giữ thư mục `.n2a` sau khi xong |

Bị lỗi mạng hoặc bấm Ctrl+C giữa chừng: chạy lại đúng lệnh cũ, các đoạn đã đọc được lấy từ cache. Giọng đã đọc được giữ lại sau khi render (mặc định 48 giờ kể từ lần cuối dùng đến; `n2a run` tự dọn phần quá hạn khi hàng chờ trống) để render lại, ví dụ khi đổi ảnh bìa, mà không phải đọc lại: chỉnh bằng `n2a settings set --keep-hours N` (0 = không giữ) hoặc trong Cài đặt của app, dọn tay bằng `n2a cache clean`. ffmpeg đã đi kèm; muốn dùng bản khác thì đặt `N2A_FFMPEG`/`N2A_FFPROBE`.

Mã thoát: 0 thành công · 1 lỗi khi đọc hoặc ghép · 2 lỗi đầu vào hoặc tham số · 130 bị ngắt.

## Thư viện nhiều truyện

Quản lý nhiều truyện, nhiều chương hoàn toàn bằng dòng lệnh. Thư mục thư viện chứa `library.db`, mỗi truyện một thư mục (`text/`, `out/`, thumbnail, nền video).

```bash
n2a library init D:\n2a-thu-vien
n2a story add --name "Đấu Phá Thương Khung"            # in slug: dau-pha-thuong-khung
n2a chapter add dau-pha-thuong-khung chuong1.txt
type chuong2.txt | n2a chapter add dau-pha-thuong-khung - --source-url https://…/2
n2a run                                                  # làm mọi chương mới (job tự động)
n2a status                                               # chương nào có video, lệch, mất file
n2a job create --story dau-pha-thuong-khung --chapters 2 # tạo lại chương 2
```

Mọi lệnh nhận `--json` (một đối tượng JSON trên stdout) và có mã thoát ổn định, ; chạy `n2a --help` để xem.

## Phát triển

Cần Node 24 (xem `.nvmrc`).

```bash
npm ci                         # cần mạng: tải ffmpeg
npm run check                  # kiểm tra kiểu, test, build, smoke
npm run test:network           # test gọi dịch vụ thật (edge; gateway tương thích OpenAI khi có N2A_OAI_BASE_URL, tùy chọn N2A_OAI_KEY, N2A_OAI_MODEL, N2A_OAI_VOICE)
npm run build:cli && node dist/cli/n2a.js --help
npm link                       # có lệnh `n2a` trong PATH
npm run build:app && npx electron .     # mở cửa sổ ứng dụng
```

Dựng bộ cài Windows: trên Windows `npm run package:installer` (cần Go; ra `dist/installer/`). Số phiên bản = `major.minor` trong `package.json` + `N2A_BUILD_NUMBER` (số lần chạy CI); `N2A_COMMIT` là commit. Test launcher: `npm run test:launcher`. Cách thêm job CI: [docs/ci-installer.md](docs/ci-installer.md).

Dựng gói zip Windows: trên Windows `npm run package:win`; từ WSL thêm `-- --node <node.exe> --ffmpeg <ffmpeg.exe>` của Windows (node.exe phải cùng phiên bản với `node` đang chạy).

Tài liệu: [nghiệp vụ](docs/nghiep-vu.md) · [thiết kế hệ thống](docs/thiet-ke-he-thong.md) · [roadmap](docs/ROADMAP.md).
