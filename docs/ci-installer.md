# CI cho bộ cài (giai đoạn 3c)

Workflow `.github/workflows/installer.yml` (đã thêm 2026-12-13) chạy trên `windows-latest` mỗi lần push vào `main`, khi chạy tay, và trên PR đụng tới phần đóng gói (`installer/`, `electron-builder.yml`, các script đóng gói, `package.json`). Một lần chạy:

1. `npm run build:e2e-tools`.
2. Build một bộ cài cũ (`N2A_BUILD_NUMBER=0`, bản `0.0.0`) chỉ để thử cài đè.
3. Build bộ cài thật (`N2A_BUILD_NUMBER` = số lần chạy) và kiểm bố cục `win-unpacked` (app, `tools\ffmpeg.exe`, `tools\ffprobe.exe`, font; không có `bin\`).
4. `scripts/e2e/installer-windows.mjs`: cài im lặng bản cũ cho người dùng hiện tại; kiểm thư mục `%LOCALAPPDATA%\Programs\n2a`, shortcut Start menu, `PATH` không đổi, số phiên bản; dựng thư viện có một chương bằng `lib-tools` rồi mở app đã cài và chờ nó tự chuyển xong chương (giọng `fake`, ffmpeg trong `resources\tools`, fuse `runAsNode` tắt); mở bản thứ hai thì nó tự thoát; cài đè bản mới (số phiên bản tăng, thư viện và cấu hình còn nguyên); gỡ cài đặt im lặng (app và shortcut mất, thư viện và `%APPDATA%\n2a` còn, `PATH` không đổi).
5. Lưu artifact `n2a-installer` (14 ngày).

Không kiểm được trên runner: khay hệ thống, hộp hỏi xoá cấu hình khi gỡ (gỡ im lặng bỏ qua hộp này), khởi động lại Windows giữa chừng, cảnh báo SmartScreen. Runner chạy quyền admin; việc "không cần admin" dựa vào `perMachine: false`, `allowElevation: false` và thư mục cài nằm trong `%LOCALAPPDATA%`.

Merge vào `main` thì thêm job `installer` vào các check bắt buộc (roadmap 5.8).

## Bảo mật `claude-code.yml`

Repo hiện là private nên rủi ro thấp: chỉ người có quyền vào repo mới gọi được `@claude`. Ba việc rẻ nên làm (nội dung đầy đủ trong `docs/ci-workflow-changes.md`, mục C): chỉ chạy khi tác giả là `OWNER`/`MEMBER`/`COLLABORATOR`, đặt `timeout-minutes`, và ghim plugin `obra/superpowers` vào một commit đã duyệt nếu `plugin_marketplaces` cho phép. Hiện plugin chưa ghim; vì repo private nên rủi ro đó tạm chấp nhận. Nếu repo chuyển public, đây thành rủi ro Cao (PAT ghi và OAuth cùng job với plugin chưa ghim) và phải làm hết.
