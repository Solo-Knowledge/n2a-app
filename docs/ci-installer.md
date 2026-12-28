# CI cho bộ cài (giai đoạn 3c)

Workflow `.github/workflows/installer.yml` (đã thêm 2026-12-13) chạy trên `windows-latest` mỗi lần push vào `main`, khi chạy tay, khi đẩy tag phiên bản (xem [Phát hành](#phát-hành)), và trên PR đụng tới phần đóng gói (`installer/`, `electron-builder.yml`, các script đóng gói, `package.json`). Một lần chạy:

1. `npm run build:e2e-tools`.
2. Build một bộ cài cũ (`N2A_BUILD_NUMBER=0`, bản `0.0.0`) chỉ để thử cài đè.
3. Build bộ cài thật (số phiên bản lấy từ tag, không có tag thì `major.minor` + số lần chạy) và kiểm bố cục `win-unpacked` (app, `tools\ffmpeg.exe`, `tools\ffprobe.exe`, font; không có `bin\`).
4. `scripts/e2e/installer-windows.mjs`: cài im lặng bản cũ cho người dùng hiện tại; kiểm thư mục `%LOCALAPPDATA%\Programs\n2a`, shortcut Start menu, `PATH` không đổi, số phiên bản; dựng thư viện có một chương bằng `lib-tools` rồi mở app đã cài và chờ nó tự chuyển xong chương (giọng `fake`, ffmpeg trong `resources\tools`, fuse `runAsNode` tắt); mở bản thứ hai thì nó tự thoát; cài đè bản mới (số phiên bản tăng, thư viện và cấu hình còn nguyên); gỡ cài đặt im lặng (app và shortcut mất, thư viện và `%APPDATA%\n2a` còn, `PATH` không đổi); cuối cùng giải nén bản portable và để nó tự chuyển một chương khi máy chưa cài n2a.
   Bước cập nhật thật (giữa cài đè và gỡ): cài lại bản cũ, mở máy chủ HTTP ở `127.0.0.1` phục vụ `latest.yml` và bộ cài mới, ghi đè `resources\app-update.yml` thành `provider: generic` trỏ về máy chủ đó, mở app với `--remote-debugging-port=9333`, nối bằng `chromium.connectOverCDP`, bấm "Cập nhật", rồi chờ tối đa 3 phút tới khi số phiên bản đã cài là bản mới, app đang chạy, log `n2a.log` có `app-start` của bản mới và dữ liệu còn nguyên. **Chưa chạy được ngoài Windows**; chỉ tin khi job xanh.
5. Lưu artifact `n2a-installer` (bộ cài `.exe`, `latest.yml` và bản portable `.zip`, 14 ngày).

## Phát hành

Đẩy tag dạng `vX.Y.Z` lên commit muốn phát hành (nên là commit trên `main` đã xanh CI):

```bash
git tag v0.1.0
git push origin v0.1.0
```

Workflow build bộ cài bản `X.Y.Z`, chạy đủ các bước trên, rồi job `release` tạo GitHub release kèm đúng file `.exe`, `latest.yml` (app đã cài đọc file này để biết có bản mới) và `.zip` portable vừa kiểm, mã SHA-256 và ghi chú tự sinh. Job `installer` đỏ thì không có release. Tag không đúng dạng (ví dụ `v0.1.0-beta`) không kích hoạt gì. Workflow này không chạy `npm run check`; việc đó do `CI` làm trên `main`.

## Giới hạn

Không kiểm được trên runner: khay hệ thống, hộp hỏi xoá cấu hình khi gỡ (gỡ im lặng bỏ qua hộp này), khởi động lại Windows giữa chừng, cảnh báo SmartScreen. Runner chạy quyền admin; việc "không cần admin" dựa vào `perMachine: false`, `allowElevation: false` và thư mục cài nằm trong `%LOCALAPPDATA%`.

Merge vào `main` thì thêm job `installer` vào các check bắt buộc (roadmap 5.8).
