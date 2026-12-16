# Thay đổi workflow cho đợt 3 (CB-06, CB-07) - việc làm tay

> **[2026-12-13]** Mục A-D đã áp dụng. `installer.yml` (mục B) có thêm bước kiểm cài đặt thật (`scripts/e2e/installer-windows.mjs`) và chạy cả trên PR đụng tới phần đóng gói. Mục C hết hiệu lực: workflow đã xoá (2026-12-16).

Bot không sửa được `.github/workflows/`. Người có quyền ghi workflow làm các mục A-D dưới đây, mỗi mục một commit. Làm xong thì đổi dòng "Trạng thái" bên dưới thành `đã áp dụng`: test canh `src/boundaries/workflows.test.ts` chỉ chạy khi dòng đó đúng, để nhánh không đỏ trước khi workflow được sửa.

Trạng thái: đã áp dụng

## A. `.github/workflows/ci.yml` (CB-06, E2E-03)

- `on:` thêm trước `pull_request`, để CI chạy lại trên `main`:

  ```yaml
  push:
    branches: [main]
    paths-ignore: ["docs/**", "**/*.md", ".gitignore", ".gitattributes", ".github/workflows/claude-code.yml", ".github/workflows/network.yml"]
  ```

- Dưới `concurrency:` thêm quyền tối thiểu:

  ```yaml
  permissions:
    contents: read
  ```

- Job `check`: thêm `timeout-minutes: 30` (cùng cấp `runs-on`).
- Job `e2e-app` (khối trong `docs/ci-e2e-app.md`): thêm `timeout-minutes: 20` và một bước sau bước `test:e2e:app`:

  ```yaml
        - run: xvfb-run -a npm run test:e2e:flows
  ```

- Hai bước "Build Windows package" / "Upload" đã có điều kiện `push` + `main`: không sửa.

## B. `.github/workflows/installer.yml` (CB-06)

Chép khối YAML trong `docs/ci-installer.md` (đã có `permissions` và `timeout-minutes: 45`). Merge xong thì thêm job vào các check bắt buộc (roadmap 5.8). Nếu chưa muốn bật, bỏ mục này và README giữ câu "workflow `Installer` chưa bật" (test canh chấp nhận cả hai cách).

## C. `.github/workflows/claude-code.yml` (CB-07)

Không còn hiệu lực: workflow đã bị xoá ngày 2026-12-16, sau khi repo chuyển public (PAT ghi và OAuth nằm cùng job với plugin chưa ghim). Nội dung cũ ở lịch sử git.

## D. Giai đoạn 4: bỏ CLI (`.github/workflows/ci.yml`, job `check`)

Mục D đã áp dụng (2026-12-13): bốn bước đã xoá khỏi `ci.yml`, `ctrlc-helper.cs` và script `test:e2e` đã xoá. Dòng "Trạng thái" ở đầu file vẫn chỉ các mục A-C. Phần dưới giữ làm lịch sử.


- Xoá bốn bước: "Build Ctrl+C helper", `- run: npm run test:e2e`, "Build Windows package", "Upload Windows package".
- Đổi chú thích bước `npm run check` thành `# typecheck → test → build app → build e2e tools → smoke`.
- Làm xong thì xoá `scripts/e2e/ctrlc-helper.cs` (file giữ chỗ cho bước "Build Ctrl+C helper") và script `test:e2e` (lệnh rỗng chỉ để workflow cũ không đỏ) khỏi `package.json`.
- Job `e2e-app` (`docs/ci-e2e-app.md`) dùng `npm run build:e2e-tools` thay `build:cli`; job `Installer` (`docs/ci-installer.md`) bỏ `actions/setup-go` và `npm run test:launcher`.
- Cảnh báo: chạy tay workflow CI (`workflow_dispatch`) trước khi áp dụng mục D sẽ đỏ ở bước "Build Windows package", vì `package:win` không còn. Job `check` trên Windows cần file giữ chỗ `scripts/e2e/ctrlc-helper.cs` (hoặc mục D đã áp dụng), nếu không bước "Build Ctrl+C helper" sẽ đỏ.
