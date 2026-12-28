### Task 4: Phát hành `latest.yml` và thử cập nhật thật trên Windows

**Files:**
- Modify: `electron-builder.yml`, `scripts/e2e/installer-windows.mjs`, `src/boundaries/workflows.test.ts`
- Modify (tài liệu): `README.md`, `AGENTS.md`, `docs/ROADMAP.md`, `docs/ci-installer.md`, `docs/thiet-ke-he-thong.md`, `docs/superpowers/specs/2026-11-30-n2a-phase-3c-design.md`

**Interfaces:**
- Consumes: nút "Cập nhật" (Task 3), dòng log `app-start` có `version`.

`.github/workflows/installer.yml` **đã sửa xong trước khi giao kế hoạch** (kiểm `app-update.yml` và `latest.yml`, đưa `latest.yml` vào artifact và release; test canh trong `workflows.test.ts`). Không sửa thêm file nào trong `.github/workflows/`.

- [ ] **Step 1: Viết test hỏng** trong `workflows.test.ts`: `the installer is built with the update feed of this repo`: `electron-builder.yml` có `provider: github`, `owner: Solo-Knowledge`, `repo: n2a-app`. Chạy → FAIL.
- [ ] **Step 2: Sửa cấu hình.** `electron-builder.yml` thêm `publish: { provider: github, owner: Solo-Knowledge, repo: n2a-app }`; script đóng gói giữ `--publish never`. Chạy lại test → PASS.
- [ ] **Step 3: Thêm bước cập nhật thật** vào `installer-windows.mjs`, giữa bước 4 và 5:
  1. Cài lại bản cũ (`install(oldSetup)`), kiểm `displayVersion() === oldVersion`.
  2. Mở HTTP server ở `127.0.0.1`, cổng tự chọn, phục vụ `latest.yml` và bộ cài mới từ thư mục của `newSetup`. Ghi đè `resources\app-update.yml` trong thư mục cài thành `provider: generic`, `url: http://127.0.0.1:<cổng>`, `updaterCacheDirName: n2a-updater`.
  3. Mở app với `--remote-debugging-port=9333`, nối bằng `chromium.connectOverCDP` (thử lại tới 60 giây), chờ và bấm nút "Cập nhật".
  4. Chờ tối đa 3 phút tới khi `displayVersion() === newVersion`, app đang chạy, và `%APPDATA%\n2a\logs\n2a.log` có dòng `app-start` với `"version":"<newVersion>"` ghi sau lúc bấm.
  5. Kiểm cấu hình, thư viện và chương đã chuyển còn nguyên; `killApp()`.

  Server chạy cùng tiến trình với script, nên từ lúc bấm nút chỉ dùng chờ bất đồng bộ giữa các lần hỏi; `execFileSync` dài sẽ chặn việc tải. Đóng server trong `finally`.
- [ ] **Step 4: Sửa tài liệu.** README: mục Cài đặt nói cách cập nhật trong app, bản portable, và rằng 0.1.0 phải cài tay một lần. Roadmap: bỏ "tự cập nhật" khỏi "Không làm" (giữ "Ký số bộ cài"), thêm mục đã làm. Spec 3c: ghi chú dòng "Tự cập nhật" đã được thay. `ci-installer.md`: `latest.yml` và bước thử mới. `AGENTS.md`, `thiet-ke-he-thong.md`: hai module mới và quy tắc dừng thư viện trước khi chạy bộ cài. Spec này: trạng thái thành "đã làm".
- [ ] **Step 5:** `npm run check` → PASS. Commit `ci(update): đăng latest.yml và thử cập nhật thật`.
- [ ] **Step 6: Ghi rõ phần chưa kiểm.** Bước cập nhật thật chỉ chạy được trên Windows, qua workflow `Installer` của PR. Trong mô tả PR ghi: chưa kiểm trên Windows, chỉ merge khi job `installer` xanh và log có các dòng `ok` của bước cập nhật. Task này xong khi Step 5 xong; không chờ job đó.

Phát hành (người dùng làm sau khi vào `main`): đẩy tag, ví dụ `v0.2.0`, và cài tay bản đó một lần. Lần cập nhật thật đầu tiên từ GitHub là bản kế tiếp.
