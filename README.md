# n2a — chuyển tiểu thuyết thành audio

Công cụ chuyển một file `.txt` tiếng Việt (UTF-8) thành một video đọc truyện: file `.mp4` (audio kèm ảnh) và file phụ đề `.srt` đặt cạnh, bằng giọng đọc miễn phí của Microsoft Edge. Gồm một lệnh dòng lệnh và (sau này) một ứng dụng desktop (Electron).

**Trạng thái:** đã xong giai đoạn 2 (thư viện nhiều truyện, job, `n2a run`) theo [lộ trình](docs/superpowers/specs/2026-11-30-n2a-roadmap-design.md): lệnh `n2a` bằng TypeScript làm được như bản Python cũ (nhánh `backup`), chạy trên Linux và Windows. Ứng dụng desktop chưa có chức năng.

## Dùng thử trên Windows (không cần cài gì)

1. Tải artifact `n2a-windows` từ trang chạy CI (tab Actions → job `check (windows-latest)` → Artifacts) rồi giải nén.
2. Trong `cmd` hoặc PowerShell, ở thư mục vừa giải nén:

```bat
n2a.exe convert "C:\Truyện\chương 1.txt"
n2a.exe voices
```

`n2a.exe` đã chứa sẵn Node; `ffmpeg.exe` và `ffprobe.exe` phải nằm cạnh nó. Windows SmartScreen có thể cảnh báo vì file chưa được ký ("Chạy tiếp"/"More info → Run anyway").

## Cách dùng

```bash
n2a convert truyen.txt                      # → truyen.mp4 + truyen.srt
n2a convert truyen.txt -o out/chuong1.mp4 --image bia.jpg --voice vi-VN-NamMinhNeural --rate 1.2
n2a voices --lang vi
```

| Tuỳ chọn | Ý nghĩa |
|---|---|
| `-o, --output` | File `.mp4` kết quả (mặc định: cùng tên file vào, đuôi `.mp4`); file `.srt` cùng tên gốc nằm cạnh |
| `--image` | Ảnh JPG, PNG hoặc GIF làm hình video, 1280×720 (mặc định: nền tối). GIF được lặp suốt video |
| `--voice` | Giọng đọc (mặc định `vi-VN-HoaiMyNeural`) |
| `--rate` | Hệ số tốc độ (1.0 = bình thường) |
| `--concurrency` | Số lượt gửi cùng lúc (mặc định 2) |
| `--keep-work` | Giữ thư mục `.n2a` sau khi xong |

Bị lỗi mạng hoặc bấm Ctrl+C giữa chừng: chạy lại đúng lệnh cũ, các đoạn đã đọc được lấy từ cache. ffmpeg đã đi kèm; muốn dùng bản khác thì đặt `N2A_FFMPEG`/`N2A_FFPROBE`.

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

Mọi lệnh nhận `--json` (một đối tượng JSON trên stdout) và có mã thoát ổn định, để crawler gọi được; xem [hợp đồng JSON](docs/cli-json.md) hoặc chạy `n2a --help`.

## Phát triển

Cần Node 24 (xem `.nvmrc`).

```bash
npm ci                         # cần mạng: tải ffmpeg
npm run check                  # kiểm tra kiểu, test, build, smoke
npm run test:network           # test gọi edge-tts thật
npm run build:cli && node dist/cli/n2a.js --help
npm link                       # có lệnh `n2a` trong PATH
npm run build:app && npx electron .     # mở cửa sổ ứng dụng
```

Dựng gói Windows: trên Windows `npm run package:win`; từ WSL thêm `-- --node <node.exe> --ffmpeg <ffmpeg.exe>` của Windows (node.exe phải cùng phiên bản với `node` đang chạy).

Tài liệu: [nghiệp vụ](docs/nghiep-vu.md) · [thiết kế hệ thống](docs/thiet-ke-he-thong.md) · [hợp đồng `--json`](docs/cli-json.md).
