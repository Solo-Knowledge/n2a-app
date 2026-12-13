# CI cho bộ cài (giai đoạn 3c)

Bot không sửa được `.github/workflows/`, nên workflow dưới đây cần người có quyền thêm vào thành `.github/workflows/installer.yml`. Nó build bộ cài trên `windows-latest` mỗi lần push vào `main` và khi chạy tay, rồi lưu artifact (điều kiện hoàn thành 1 của spec 3c).

```yaml
name: Installer

on:
  push:
    branches: [main]
    paths-ignore: ["docs/**", "**/*.md"]
  workflow_dispatch:

concurrency:
  group: installer-${{ github.ref }}
  cancel-in-progress: true

permissions:
  contents: read

jobs:
  installer:
    runs-on: windows-latest
    timeout-minutes: 45
    env:
      ELECTRON_SKIP_BINARY_DOWNLOAD: "0"
      N2A_BUILD_NUMBER: ${{ github.run_number }}
      N2A_COMMIT: ${{ github.sha }}
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version-file: .nvmrc
          cache: npm
      - run: npm ci --no-audit --no-fund
      - name: Build installer
        run: npm run package:installer
      - name: Installed layout has the app, tools and font (no launcher, no PATH)
        shell: pwsh
        run: |
          foreach ($p in 'n2a.exe', 'resources\tools\ffmpeg.exe', 'resources\tools\ffprobe.exe', 'resources\fonts\DejaVuSans.ttf') {
            if (-not (Test-Path "dist\installer\win-unpacked\$p")) { throw "thiếu $p" }
          }
          if (Test-Path "dist\installer\win-unpacked\bin") { throw "bin\ không còn: launcher đã bỏ" }
      - uses: actions/upload-artifact@v7
        with:
          name: n2a-installer
          path: dist/installer/n2a-setup-*.exe
          retention-days: 14
```

Merge vào `main` thì thêm job này vào các check bắt buộc (roadmap 5.8).

## Bảo mật `claude-code.yml`

Repo hiện là private nên rủi ro thấp: chỉ người có quyền vào repo mới gọi được `@claude`. Ba việc rẻ nên làm (nội dung đầy đủ trong `docs/ci-workflow-changes.md`, mục C): chỉ chạy khi tác giả là `OWNER`/`MEMBER`/`COLLABORATOR`, đặt `timeout-minutes`, và ghim plugin `obra/superpowers` vào một commit đã duyệt nếu `plugin_marketplaces` cho phép. Hiện plugin chưa ghim; vì repo private nên rủi ro đó tạm chấp nhận. Nếu repo chuyển public, đây thành rủi ro Cao (PAT ghi và OAuth cùng job với plugin chưa ghim) và phải làm hết.
