# n2a — Giai đoạn 0: Khung dự án TypeScript và CI

Ngày: 2026-11-30
Liên quan: [Roadmap](2026-11-30-n2a-roadmap-design.md) · Giai đoạn sau: [1a](2026-11-30-n2a-phase-1a-design.md)

Ký hiệu: phần không ghi chú là quyết định của người dùng (thường đã có trong roadmap). Phần ghi *(quyết định của Claude)* là đề xuất người dùng chưa chốt riêng. Người xây dựng được đổi nếu có lý do, nhưng phải ghi lại lý do.

## 1. Mục đích

Tạo chỗ để viết TypeScript, và kiểm chứng trên **Windows thật** ngay từ đầu. Mọi giai đoạn sau đều dựa vào khung này và vào CI Windows. Rủi ro lớn nhất của roadmap là "chạy trong WSL nhưng hỏng trên Windows", nên CI Windows phải có trước khi viết dòng lõi nào.

## 2. Phạm vi

**Làm**
- Tạo nhánh `backup` từ `main` hiện tại (bản Python) và đẩy lên GitHub.
- Dựng khung TypeScript nằm cạnh code Python. Code Python được giữ nguyên tới cuối giai đoạn 1a.
- Chọn công cụ build, test, kiểm tra kiểu, và chốt cấu trúc thư mục.
- Dựng một app Electron rỗng (một cửa sổ, một dòng chữ), build được nhưng chưa đóng gói bộ cài.
- Dựng một CLI rỗng (`n2a --version`).
- Thêm workflow GitHub Actions chạy trên `ubuntu-latest` và `windows-latest`.
- Thêm test ranh giới (mục 3.3).
- Cập nhật `factory/checks.sh` để chạy thêm phần TypeScript.

**Không làm** (để giai đoạn sau)
- Bất kỳ logic nghiệp vụ nào (giai đoạn 1a).
- Bộ cài, ký số, khay hệ thống (giai đoạn 3c).
- SQLite (giai đoạn 2).

## 3. Thiết kế

### 3.1 Công cụ *(quyết định của Claude)*

| Việc | Chọn | Lý do |
|---|---|---|
| Runtime | Node LTS hiện hành, ghim trong `.nvmrc` hoặc `engines` | CLI ở giai đoạn 1–2 chạy bằng Node; sau này chạy bằng Node bên trong Electron |
| Trình quản lý gói | npm, có `package-lock.json` | Có sẵn trên runner Windows, không cần cài thêm |
| Ngôn ngữ | TypeScript `strict` | |
| Test | Vitest | Nhanh, chạy được TS trực tiếp, chạy tốt trên Windows |
| Build app | electron-vite (main, preload, renderer) | Cấu hình sẵn cho ba tiến trình của Electron |
| Đóng gói CLI | esbuild, gộp thành một file JS | Tiện phân phối ở giai đoạn 1a, 2 và 3c |
| UI | React | Hệ sinh thái lớn nhất; chỉ cần một component mẫu ở giai đoạn này |

Người xây dựng kiểm tra phiên bản hiện hành của từng công cụ khi dựng. Không ghim theo trí nhớ.

### 3.2 Cấu trúc thư mục *(quyết định của Claude)*

Một package duy nhất (không dùng monorepo) để đơn giản:

```
package.json, tsconfig*.json, electron.vite.config.ts, vitest.config.ts
src/
  core/        # lõi thuần TS, không import electron, không biết CLI/app
  cli/         # điểm vào CLI, chỉ gọi core
  main/        # tiến trình main của Electron
  preload/
  renderer/    # UI React
  (src/n2a/ của Python giữ nguyên tới cuối 1a)
```

Test đặt cạnh mã nguồn, dạng `*.test.ts`, để không lẫn với `tests/` của Python.

### 3.3 Test ranh giới

Thêm một test Vitest quét import trong `src/`, và test này phải đỏ khi:
- `src/core/**` import `electron`, hoặc import từ `src/main`, `src/renderer`, `src/cli`;
- một thư viện edge-tts (giai đoạn 1a mới có) bị import ngoài file provider edge. Danh sách tên package bị cấm để trong test.

Quy tắc ranh giới của MVP như vậy được giữ tự động, không dựa vào việc nhớ.

### 3.4 CI

- Workflow `ci.yml` chạy khi push và khi có PR. Ma trận gồm `ubuntu-latest` và `windows-latest`. Các bước: `npm ci` → kiểm tra kiểu → test → build CLI → build app (electron-vite build, không đóng gói).
- Một bước smoke chạy CLI vừa build (`node <cli>.js --version`) trên cả hai runner. Bước này kiểm tra CLI in được ra stdout.
- Có cache npm để tiết kiệm phút chạy CI (repo private, phút Windows tính gấp đôi).
- Chưa có test mạng.
- Không chạy test Python trên CI. Bản Python không có CI từ trước và sẽ bị xoá ở cuối giai đoạn 1a.

### 3.5 `factory/checks.sh` và tài liệu

- `checks.sh` chạy thêm `npm ci`, kiểm tra kiểu, test và build, sau phần Python hiện có.
- Thêm vào `.gitignore` các thư mục `node_modules/`, `out/` hoặc `dist/` của build.
- `AGENTS.md` thêm mục "Setup TypeScript": lệnh cài, lệnh test. Chưa viết lại toàn bộ file.

## 4. Điều kiện hoàn thành

1. Nhánh `backup` có trên GitHub, trỏ vào commit `main` ngay trước khi bắt đầu giai đoạn 0.
2. Trong WSL, `npm ci && npm test && npm run build` đều thành công.
3. CI xanh trên cả `ubuntu-latest` và `windows-latest`, gồm ít nhất một test mẫu, test ranh giới, và bước smoke `--version`.
4. Test ranh giới đã được thử là **bắt được lỗi**: tạm thêm `import 'electron'` vào `src/core`, thấy test đỏ, rồi bỏ đi.
5. `uv run pytest` của Python vẫn qua (chưa đụng gì).
6. `factory/checks.sh` chạy được và trả về 0.

## 5. Cách làm

Làm trực tiếp theo kế hoạch trong phiên làm việc, không qua software factory *(quyết định của Claude)*. Lý do: stack đang được thay, và factory chưa có checks cho TypeScript. Cách làm sẽ được xem lại trước giai đoạn 2 (mục 8 của roadmap).

## 6. Để lại cho người xây dựng

- Tên chính xác các script npm, cấu hình tsconfig, cách tổ chức `vitest.config.ts`.
- Có dùng ESLint/Prettier hay không (không bắt buộc).
