# CI cho bộ cài (giai đoạn 3c)

Bot không sửa được `.github/workflows/`, nên workflow dưới đây cần người có quyền thêm vào thành `.github/workflows/installer.yml`. Nó build bộ cài trên `windows-latest` mỗi lần push vào `main` và khi chạy tay, test launcher, rồi lưu artifact (điều kiện hoàn thành 1 của spec 3c).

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

jobs:
  installer:
    runs-on: windows-latest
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
      - uses: actions/setup-go@v6
        with:
          go-version-file: tools/launcher/go.mod
      - run: npm ci --no-audit --no-fund
      - name: Launcher tests (args % & ^ ! and accents, stdin, exit codes 0/1/2/3/130)
        run: npm run test:launcher
      - name: Build installer
        run: npm run package:installer
      - name: Installed layout has the launcher, cli.js, tools
        shell: pwsh
        run: |
          $u = Get-ChildItem dist\installer\win-unpacked
          foreach ($p in 'bin\n2a.exe', 'resources\cli.js', 'resources\tools\ffmpeg.exe', 'resources\tools\ffprobe.exe', 'resources\fonts\DejaVuSans.ttf') {
            if (-not (Test-Path "dist\installer\win-unpacked\$p")) { throw "thiếu $p" }
          }
          # runAsNode fuse must stay on: the launcher depends on it.
          $v = & "dist\installer\win-unpacked\bin\n2a.exe" --version
          if ($LASTEXITCODE -ne 0 -or -not $v) { throw "n2a --version lỗi: $v" }
          Write-Output $v
          $s = & "dist\installer\win-unpacked\bin\n2a.exe" voices --provider fake
          if ($LASTEXITCODE -ne 0 -or -not ($s -match 'fake-vi')) { throw "n2a voices lỗi: $s" }
      - uses: actions/upload-artifact@v7
        with:
          name: n2a-installer
          path: dist/installer/n2a-setup-*.exe
          retention-days: 14
```

Merge vào `main` thì thêm job này vào các check bắt buộc (roadmap 5.8).
