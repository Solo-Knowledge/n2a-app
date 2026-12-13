# CI cho e2e app (đợt 1, E2E-03)

> **[2026-12-13]** Đã áp dụng: job `e2e-app` (có thêm bước `test:e2e:flows`) và `timeout-minutes` của `check` nằm trong `ci.yml`. Phần dưới giữ làm lịch sử.

Bot không sửa được `.github/workflows/`, nên hai thay đổi dưới đây cần người có quyền ghi workflow dán vào `.github/workflows/ci.yml`. Test chạy `scripts/e2e/app.mjs` với Electron thật dưới Xvfb; một lần chạy khoảng một phút trên máy dev.

## Khối 1: job mới

Thêm vào `jobs:` của `ci.yml`, cùng cấp với `check`:

```yaml
  e2e-app:
    # End-to-end with real Electron under Xvfb (scripts/e2e/app.mjs). Linux only: one run is about a minute.
    runs-on: ubuntu-latest
    timeout-minutes: 15
    env:
      # The app tests launch Electron, so (unlike `check`) the binary must be downloaded.
      ELECTRON_SKIP_BINARY_DOWNLOAD: "0"
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version-file: .nvmrc
          cache: npm
      - run: npm ci --no-audit --no-fund
      - run: npm run build:e2e-tools
      - run: npm run build:app
      # N2A_PROVIDER=fake is set by the script itself; --no-sandbox is added on Linux by app.mjs.
      - run: xvfb-run -a npm run test:e2e:app
      # Ba kịch bản cache, xuất/nhập cài đặt, popup sửa truyện (đợt 3, scripts/e2e/flows). Khoảng một phút.
      - run: xvfb-run -a npm run test:e2e:flows
```

## Khối 2: giới hạn thời gian cho job `check`

Thêm một dòng vào job `check` hiện có, cùng cấp với `runs-on`:

```yaml
    timeout-minutes: 30
```

## Lưu ý

- Job này chưa chạy thử trên runner thật: chạy một lần bằng `workflow_dispatch` và ghi lại thời gian thật cùng kết quả.
- `paths-ignore` của workflow đã bỏ `docs/**`, đúng ý (đổi tài liệu không chạy CI).
- Nếu Electron thiếu thư viện hệ thống trên `ubuntu-latest`, thêm bước `sudo apt-get install -y libgbm1 libnss3 libasound2t64` (tên gói chỉ là gợi ý, kiểm theo lỗi thật).
- Nên thêm `permissions: contents: read` cho workflow (CB-06, ngoài phạm vi đợt 1).
- Chưa đưa `e2e-app` vào check bắt buộc của nhánh `main`: chạy một tuần để đo độ ổn định rồi quyết định.
- Sau khi dán xong, cập nhật câu "CI does not run it yet" trong `AGENTS.md` thành "CI runs it in the `e2e-app` job".
