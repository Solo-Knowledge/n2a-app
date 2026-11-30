# n2a — chuyển tiểu thuyết thành audio

Công cụ chuyển một file `.txt` tiếng Việt (UTF-8) thành audio đọc liền mạch. Gồm một lệnh dòng lệnh và một ứng dụng desktop (Electron).

**Trạng thái:** đang viết lại bằng TypeScript theo [lộ trình](docs/superpowers/specs/2026-11-30-n2a-roadmap-design.md). Đã xong giai đoạn 0 (khung dự án và CI). Lệnh `n2a` và ứng dụng hiện chưa có chức năng. Bản Python cũ vẫn dùng được ở nhánh `backup`.

## Cài đặt để phát triển

Cần Node 24 (xem `.nvmrc`).

```bash
npm ci
npm run check                  # kiểm tra kiểu, test, build, smoke
```

## Chạy thử

```bash
npm run build:cli && node dist/cli/n2a.js --help
npm run build:app && npx electron .     # mở cửa sổ ứng dụng
```
