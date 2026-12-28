### Task 2: Nối electron-updater, lệnh và đường thoát

**Files:**
- Create: `src/main/update-backend.ts`
- Modify: `package.json`, `package-lock.json`, `src/main/api.ts`, `src/main/controller.ts` (`ControllerDeps`, `READS`, `LOGGED_READS`), `src/main/index.ts`
- Test: `src/main/controller.test.ts`

**Interfaces:**
- Consumes: `Updates`, `UpdateBackend` (Task 1).
- Produces: `ControllerDeps.updates?: Updates`; các lệnh `updateStatus(): UpdateStatus`, `checkUpdate()`, `downloadUpdate()`, `cancelUpdate()`, `installUpdate()`, `dismissUpdate()`, `openUpdatePage()`, sáu lệnh sau trả `void`/`Promise<void>`; `electronBackend(): UpdateBackend`.

- [ ] **Step 1: Viết test hỏng** trong `controller.test.ts`, dùng `Updates` thật với backend giả:
  - `update commands work without a library and emit no "changed"`: gọi `checkUpdate`, `downloadUpdate`, `installUpdate`; `updateStatus` cho `{ current: "0.1.0", state: { kind: "installing", version: "0.2.0" } }`; `events` không có `changed`.
  - `without an updater the status is unsupported`: `{ current: VERSION, state: { kind: "unsupported" } }`; các lệnh khác không ném lỗi.
  - `downloadUpdate does not wait for the download`: lệnh trả về khi backend còn đang tải (IPC không bị giữ nhiều phút).
- [ ] **Step 2:** `npx vitest run src/main/controller.test.ts -t update` → FAIL.
- [ ] **Step 3:** `npm install electron-updater@^6.8.12` (vào `dependencies`), rồi thêm các lệnh vào `api.ts`. Cả bảy tên vào `READS`; tất cả trừ `updateStatus` vào `LOGGED_READS`.
- [ ] **Step 4: Viết `electronBackend()`.** Nạp bằng `import updater from "electron-updater"` và chỉ đọc `updater.autoUpdater` bên trong hàm (getter tạo đối tượng, không được chạy ngoài Windows). Đặt các cờ ở Global Constraints, gắn một listener `error` thường trực. `check` dùng `isUpdateAvailable` của kết quả; `download` nối `AbortSignal` với `CancellationToken` và gỡ listener `download-progress` khi xong; `install` gọi `quitAndInstall(true, true)` và chuyển sự kiện `error` tới `onError`.
- [ ] **Step 5: Nối trong `index.ts`:**
  - backend chỉ khi `app.isPackaged && process.platform === "win32"`; `canInstall` = có `Uninstall n2a.exe` cạnh `process.execPath`.
  - `emit` gửi `{ type: "update", status }` tới cửa sổ qua `n2a:event`.
  - Tách phần dừng trong `before-quit` thành `stopOnce(): Promise<void>`: đặt `quitting = true`, chạy `withTimeout(controller.shutdown(), SHUTDOWN_TIMEOUT_MS)` đúng một lần, các lần gọi sau nhận cùng promise. `before-quit` cho qua khi nó đã xong. `beforeInstall` là `stopOnce`.
  - `relaunch` = `app.relaunch(); app.quit()`.
  - Gọi `void updates.autoCheck()` sau `started = true` và trong `showWindow()`.
- [ ] **Step 6:** `npm run check` → PASS; `npm run build:e2e-tools && xvfb-run -a npm run test:e2e:app` → PASS (thoát sạch vẫn như cũ).
- [ ] **Step 7: Commit** `feat(update): nối electron-updater và lệnh cập nhật`

---

