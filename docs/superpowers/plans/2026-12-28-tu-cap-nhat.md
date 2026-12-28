# Cập nhật ngay trong app Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mở n2a là biết có bản mới; bấm "Cập nhật" thì app tải, cài và tự mở lại.

**Architecture:** `Updates` (`src/main/updater.ts`) là máy trạng thái không dính Electron, nhận một `UpdateBackend`. `src/main/update-backend.ts` bọc `electron-updater`. Renderer chỉ vẽ trạng thái nhận qua sự kiện `update` và gọi lệnh qua `api`. CI đăng `latest.yml` và thử cập nhật thật trên Windows.

**Tech Stack:** TypeScript, Electron 45, `electron-updater` ^6.8.12 (dist-tag `v26`, đi với `electron-builder` 26), React 19, Vitest, Playwright.

**Spec:** [docs/superpowers/specs/2026-12-28-tu-cap-nhat-design.md](../specs/2026-12-28-tu-cap-nhat-design.md). Đọc trước.

**Nền:** nhánh `feat/tu-cap-nhat` tách từ `feat/log-van-hanh` vì cần `OpLog`. [Kế hoạch log](2026-12-28-log-van-hanh.md) chưa làm và cũng sửa `index.ts`, `App.tsx`, `run-all.mjs`; nhánh nào vào `main` sau thì rebase.

## Đã kiểm trong mã nguồn và thử (2026-12-28)

- `quitAndInstall` chạy bộ cài **trước** rồi mới gọi `app.quit()`; bộ cài chờ khoảng 1,3 giây rồi tắt tiến trình n2a. Vì vậy phải `controller.shutdown()` xong mới gọi nó.
- Nó trả `void`; lỗi chạy bộ cài đến qua sự kiện `error`. Không có listener `error` thì EventEmitter ném lỗi.
- `latest.yml` và `resources\app-update.yml` được sinh cả khi `--publish never`, miễn có mục `publish`. Chỉ target `nsis` góp vào `latest.yml`. Không có `publisherName` thì bản 6.x bỏ qua kiểm chữ ký.
- Playwright `connectOverCDP` bấm được nút trong cửa sổ có `devTools: false` khi app chạy với `--remote-debugging-port`.

## Global Constraints

- Không tải hay cài khi người dùng chưa bấm: `autoDownload = false`, `autoInstallOnAppQuit = false`.
- `disableDifferentialDownload = true`, `disableWebInstaller = true`, `allowPrerelease = false`, `allowDowngrade = false`.
- Tự kiểm tra lại sau 6 giờ. Lỗi tự kiểm tra chỉ ghi log.
- Kho phát hành: `Solo-Knowledge/n2a-app`. Trang thay đổi: `https://github.com/Solo-Knowledge/n2a-app/releases/tag/v<version>`.
- Renderer không truyền phiên bản, URL hay đường dẫn cho các lệnh cập nhật.
- Không có lối vào chỉ dành cho test trong bản đóng gói. CSP giữ nguyên.
- Chữ cho người dùng bằng tiếng Việt, không emoji; comment trong code bằng tiếng Anh.

## Review Focus

1. **Đang sửa chương hoặc mở hộp thoại khi tải xong.** Mong đợi: không tự khởi động lại, chữ còn nguyên. Test ở Task 3.
2. **Bấm đúp "Cập nhật" hoặc "Khởi động lại để cập nhật".** Mong đợi: chỉ tải và cài một lần. Test ở Task 1.
3. **Huỷ rồi tải lại ngay, tiến độ của lượt cũ đến muộn.** Mong đợi: lượt cũ không đổi trạng thái lượt mới. Test ở Task 1.
4. **Mất mạng khi tự kiểm tra lại trong lúc đang hiện "Có bản mới".** Mong đợi: dải vẫn còn. Test ở Task 1.
5. **Không chạy được bộ cài sau khi đã đóng thư viện.** Mong đợi: app mở lại bản cũ, không nằm chết. Test ở Task 1.

## File

| File | Trách nhiệm |
|---|---|
| `src/shared/ipc.ts` (sửa) | `UpdateState`, `UpdateStatus`, sự kiện `update` |
| `src/main/updater.ts` (mới) | Máy trạng thái `Updates` |
| `src/main/update-backend.ts` (mới) | Bọc `electron-updater` |
| `src/main/{api,controller,index}.ts` (sửa) | Lệnh, danh sách `READS`, nối dây và thoát |
| `src/renderer/src/UpdateBanner.tsx` (mới) | `useUpdate`, dải thông báo, tự cài khi an toàn |
| `src/renderer/src/{App,SettingsScreen}.tsx`, `view.ts`, `styles.css` (sửa) | Chỗ đặt dải, dòng "Phiên bản" |
| `scripts/e2e/flows/update.mjs` (mới) | E2e giao diện |
| `electron-builder.yml`, `installer.yml`, `installer-windows.mjs` (sửa) | Đăng `latest.yml`, thử cập nhật thật |

---

### Task 1: Máy trạng thái cập nhật

**Files:**
- Create: `src/main/updater.ts`
- Modify: `src/shared/ipc.ts`
- Test: `src/main/updater.test.ts`

**Interfaces:**
- Produces, trong `src/shared/ipc.ts`:

```ts
export type UpdateState =
  | { kind: "unsupported" }
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "latest" }
  | { kind: "available"; version: string; canInstall: boolean; dismissed: boolean }
  | { kind: "downloading"; version: string; percent: number }
  | { kind: "ready"; version: string }
  | { kind: "installing"; version: string }
  // version null = a check by hand failed; else the download of that version failed
  | { kind: "failed"; version: string | null; message: string; dismissed: boolean };
export type UpdateStatus = { current: string; state: UpdateState };
// AppEvent gains: { type: "update"; status: UpdateStatus }
```

- Produces, trong `src/main/updater.ts`:

```ts
export type UpdateBackend = {
  /** The newer version, or null when this one is the latest. */
  check(): Promise<string | null>;
  /** Rejects on failure, and when `signal` aborts. */
  download(onPercent: (percent: number) => void, signal: AbortSignal): Promise<void>;
  /** Starts the installer and quits the app; `onError` when it could not start. */
  install(onError: (e: unknown) => void): void;
};
export type UpdatesDeps = {
  current: string;
  backend: UpdateBackend | null; // null = unsupported
  canInstall: boolean;           // false = portable
  emit(status: UpdateStatus): void;
  beforeInstall(): Promise<void>;
  relaunch(): void;
  openUrl(url: string): Promise<void>;
  log?: Pick<OpLog, "write">;
  now?: () => number;
};
export const RECHECK_MS = 6 * 60 * 60 * 1000;
export class Updates {
  constructor(deps: UpdatesDeps);
  status(): UpdateStatus;
  autoCheck(): Promise<void>; // skipped within RECHECK_MS of the last check that was started
  check(): Promise<void>;     // by hand: shows "checking", then latest/available/failed; clears `dismissed`
  download(): Promise<void>;
  cancel(): void;
  install(): Promise<void>;
  dismiss(): void;
  openPage(): Promise<void>;
}
```

- [ ] **Step 1: Viết test hỏng** với backend giả có `check`/`download` điều khiển bằng deferred, `emit` gom vào mảng, `now` chỉnh được. Mỗi dòng là một test:

  - `autoCheck finds 0.2.0`: `{ kind: "available", version: "0.2.0", canInstall: true, dismissed: false }`, và không phát `checking`.
  - `autoCheck runs again only after 6 hours`: gọi ở 0, `RECHECK_MS - 1`, `RECHECK_MS` → `backend.check` chạy 2 lần.
  - `a failed autoCheck keeps the available state and only logs`: trạng thái vẫn `available`; log có `warn`, `update-check-failed`.
  - `a failed check by hand is shown`: `{ kind: "failed", version: null, message: "Không kiểm tra được bản mới. Kiểm tra kết nối mạng rồi thử lại.", dismissed: false }`.
  - `check by hand with nothing new gives latest`.
  - `a check by hand during an autoCheck`: chỉ một lượt `backend.check`, phát `checking`, và lỗi được hiện như kiểm tra tay.
  - `download reports whole percents once`: 10.2, 10.9, 11 → phát `percent` 0, 10, 11; xong thì `ready`.
  - `download twice starts one download`.
  - `cancel returns to available and ignores the old run`: huỷ, tải lại, lượt cũ báo 90 rồi reject → trạng thái vẫn là `downloading` của lượt mới, `percent: 0`.
  - `a failed download can be retried`: `failed` với `version: "0.2.0"`, `message: "Không tải được bản cập nhật. Chi tiết có trong log."`; `download()` lần nữa thành `downloading`.
  - `checks do nothing while downloading, ready or installing`.
  - `install closes the app's work first`: thứ tự gọi là `["beforeInstall", "install"]`; gọi hai lần vẫn chỉ một lượt; `beforeInstall` reject thì ghi log và vẫn cài.
  - `an installer that cannot start relaunches the app`: `onError` → `relaunch` được gọi đúng một lần, log `error`, `update-install-failed`.
  - `install does nothing unless ready`.
  - `dismiss hides this version, a newer one shows again`: 0.2.0 dismissed, `autoCheck` lại ra 0.2.0 vẫn `dismissed: true`, ra 0.3.0 thì `false`. `dismiss` cũng dùng được ở `failed`.
  - `portable: download opens nothing and starts nothing`: `canInstall: false` → `backend.download` không chạy.
  - `openPage`: mở `https://github.com/Solo-Knowledge/n2a-app/releases/tag/v0.2.0`; chưa biết phiên bản mới thì mở `https://github.com/Solo-Knowledge/n2a-app/releases/latest`.
  - `no backend is unsupported and every method is harmless`.

- [ ] **Step 2:** `npx vitest run src/main/updater.test.ts` → FAIL vì chưa có `./updater`.
- [ ] **Step 3: Viết kiểu và `Updates`.** Các phương thức không ném lỗi ra ngoài, trừ `openPage`. Ghi log `info` cho `update-available`, `update-downloaded`, `update-installing` (kèm `version`); lỗi dùng `errorFields`.
- [ ] **Step 4:** Chạy lại lệnh ở Step 2 → PASS; `npm run typecheck` → không lỗi.
- [ ] **Step 5: Commit** `feat(update): máy trạng thái cập nhật`

---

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

### Task 3: Dải thông báo và Cài đặt

**Files:**
- Create: `src/renderer/src/UpdateBanner.tsx`, `scripts/e2e/flows/update.mjs`
- Modify: `src/renderer/src/App.tsx`, `SettingsScreen.tsx`, `view.ts`, `styles.css`, `scripts/e2e/flows/run-all.mjs`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: `UpdateStatus` (Task 1), các lệnh `api.*` (Task 2), `leave` từ `ui.tsx`.
- Produces: `useUpdate(): UpdateStatus | undefined`, `UpdateBanner()`; trong `view.ts`: `updateBanner(s: UpdateStatus): { text: string; actions: UpdateAction[] } | null` với `type UpdateAction = "notes" | "dismiss" | "download" | "page" | "cancel" | "install" | "retry"`, và `updateNote(s: UpdateStatus): string`.

- [ ] **Step 1: Viết test hỏng** trong `view.test.ts`:

```ts
const st = (state: UpdateState): UpdateStatus => ({ current: "0.1.0", state });
const v = "0.2.0";
test("updateBanner", () => {
  const a = { kind: "available", version: v, canInstall: true, dismissed: false } as const;
  expect(updateBanner(st(a))).toEqual({ text: "Có bản mới 0.2.0 (đang dùng 0.1.0)", actions: ["notes", "dismiss", "download"] });
  expect(updateBanner(st({ ...a, canInstall: false }))?.actions).toEqual(["dismiss", "page"]);
  expect(updateBanner(st({ ...a, dismissed: true }))).toBeNull();
  expect(updateBanner(st({ kind: "downloading", version: v, percent: 45 }))).toEqual({ text: "Đang tải bản 0.2.0… 45%", actions: ["cancel"] });
  expect(updateBanner(st({ kind: "ready", version: v }))).toEqual({ text: "Đã tải xong bản 0.2.0", actions: ["install"] });
  expect(updateBanner(st({ kind: "installing", version: v }))).toEqual({ text: "Đang cài bản 0.2.0, n2a sẽ tự mở lại…", actions: [] });
  expect(updateBanner(st({ kind: "failed", version: v, message: "Hỏng", dismissed: false }))).toEqual({ text: "Hỏng", actions: ["dismiss", "retry"] });
  expect(updateBanner(st({ kind: "failed", version: null, message: "Hỏng", dismissed: false }))).toBeNull();
  for (const kind of ["unsupported", "idle", "checking", "latest"] as const) expect(updateBanner(st({ kind }))).toBeNull();
});
test("updateNote", () => {
  expect(updateNote(st({ kind: "latest" }))).toBe("Bạn đang dùng bản mới nhất.");
  expect(updateNote(st({ kind: "checking" }))).toBe("Đang kiểm tra…");
  expect(updateNote(st({ kind: "unsupported" }))).toBe("Chỉ bản đóng gói trên Windows mới kiểm tra được cập nhật.");
  expect(updateNote(st({ kind: "failed", version: null, message: "Hỏng", dismissed: false }))).toBe("Hỏng");
  expect(updateNote(st({ kind: "available", version: v, canInstall: true, dismissed: true }))).toBe("Có bản mới 0.2.0 (đang dùng 0.1.0)");
  expect(updateNote(st({ kind: "idle" }))).toBe("");
});
test("update events never reload a screen", () => {
  expect(liveDelay({ type: "update" })).toBeNull();
});
```

- [ ] **Step 2:** `npx vitest run src/renderer/src/view.test.ts` → FAIL.
- [ ] **Step 3: Viết các hàm trong `view.ts`** → PASS.
- [ ] **Step 4: Viết `UpdateBanner`.** Khung `role="status"`, class `update-banner`. Nhãn nút: "Xem thay đổi" và "Mở trang tải" (`openUpdatePage`), "Để sau", "Cập nhật", "Huỷ", "Khởi động lại để cập nhật", "Thử lại" (`downloadUpdate`). Nút `install` gọi `leave(() => api.installUpdate())`. Khi trạng thái chuyển sang `ready` lúc dải đang hiển thị: nếu trang không có `[role="dialog"]` thì gọi `installUpdate` một lần, có thì đợi bấm nút. Lỗi lệnh hiện bằng `notify`. Đặt dải trong `App.tsx` ở đầu `.content` và phía trên `<Setup>`; ở `.content` dải dính trên cùng khi cuộn.
- [ ] **Step 5: Thêm vào thẻ "Hỗ trợ"** của Cài đặt một `Row` tên `Phiên bản <current>`, note là `updateNote`, nút "Kiểm tra cập nhật" (tắt khi `unsupported`, `checking`, `downloading`, `ready`, `installing`). Trạng thái `available` đã "Để sau" thì kiểm tra tay làm dải hiện lại.
- [ ] **Step 6: Viết `update.mjs`** và thêm `"update"` vào `run-all.mjs`. Bản dev là `unsupported`, nên flow bọc handler `n2a:invoke` từ `app.evaluate` để ghi lại các lệnh `*Update*`, và gửi sự kiện `{ type: "update", status }` bằng `webContents.send`. Kiểm:
  - `available` → thấy "Có bản mới 0.2.0 (đang dùng 0.1.0)"; bấm "Cập nhật" → có lệnh `downloadUpdate`.
  - `ready` khi không mở gì → `installUpdate` được gọi đúng một lần.
  - Mở chương, sửa chữ, gửi `downloading` rồi `ready` → sau 1 giây không có `installUpdate`, chữ còn nguyên; bấm "Khởi động lại để cập nhật" → hiện câu hỏi bỏ thay đổi, chọn ở lại thì vẫn không có `installUpdate`.
  - Cài đặt: có "Phiên bản" và nút "Kiểm tra cập nhật" bị tắt.
- [ ] **Step 7:** `npm run check && xvfb-run -a npm run test:e2e:flows` → PASS. Chụp ảnh dải ở cửa sổ 960×600 và xem: chữ không tràn, không che nội dung.
- [ ] **Step 8: Commit** `feat(update): dải báo bản mới và nút kiểm tra trong Cài đặt`

---

### Task 4: Phát hành `latest.yml` và thử cập nhật thật trên Windows

**Files:**
- Modify: `electron-builder.yml`, `.github/workflows/installer.yml`, `scripts/e2e/installer-windows.mjs`, `src/boundaries/workflows.test.ts`
- Modify (tài liệu): `README.md`, `AGENTS.md`, `docs/ROADMAP.md`, `docs/ci-installer.md`, `docs/thiet-ke-he-thong.md`, `docs/superpowers/specs/2026-11-30-n2a-phase-3c-design.md`

**Interfaces:**
- Consumes: nút "Cập nhật" (Task 3), dòng log `app-start` có `version`.

Bot của plan-runner không sửa được `.github/workflows/`: task này phải chạy bằng tài khoản có quyền đó.

- [ ] **Step 1: Viết test hỏng** trong `workflows.test.ts`: `the release carries latest.yml, which installed apps read`: khối upload-artifact có `dist/installer/latest.yml`; lệnh `gh release create` có `latest.yml`; `electron-builder.yml` có `provider: github`, `owner: Solo-Knowledge`, `repo: n2a-app`. Chạy → FAIL.
- [ ] **Step 2: Sửa cấu hình.** `electron-builder.yml` thêm `publish: { provider: github, owner: Solo-Knowledge, repo: n2a-app }`; script đóng gói giữ `--publish never`. `installer.yml` thêm `dist/installer/latest.yml` vào artifact và vào `gh release create`; bảng SHA-256 vẫn chỉ có `n2a-*`. Thêm vào bước "Installed layout": có `resources\app-update.yml`, và `latest.yml` chứa đúng số phiên bản cùng tên file `n2a-setup-*.exe`. Chạy lại test → PASS.
- [ ] **Step 3: Thêm bước cập nhật thật** vào `installer-windows.mjs`, giữa bước 4 và 5:
  1. Cài lại bản cũ (`install(oldSetup)`), kiểm `displayVersion() === oldVersion`.
  2. Mở HTTP server ở `127.0.0.1`, cổng tự chọn, phục vụ `latest.yml` và bộ cài mới từ thư mục của `newSetup`. Ghi đè `resources\app-update.yml` trong thư mục cài thành `provider: generic`, `url: http://127.0.0.1:<cổng>`, `updaterCacheDirName: n2a-updater`.
  3. Mở app với `--remote-debugging-port=9333`, nối bằng `chromium.connectOverCDP` (thử lại tới 60 giây), chờ và bấm nút "Cập nhật".
  4. Chờ tối đa 3 phút tới khi `displayVersion() === newVersion`, app đang chạy, và `%APPDATA%\n2a\logs\n2a.log` có dòng `app-start` với `"version":"<newVersion>"` ghi sau lúc bấm.
  5. Kiểm cấu hình, thư viện và chương đã chuyển còn nguyên; `killApp()`.

  Server chạy cùng tiến trình với script, nên từ lúc bấm nút chỉ dùng chờ bất đồng bộ giữa các lần hỏi; `execFileSync` dài sẽ chặn việc tải. Đóng server trong `finally`.
- [ ] **Step 4: Sửa tài liệu.** README: mục Cài đặt nói cách cập nhật trong app, bản portable, và rằng 0.1.0 phải cài tay một lần. Roadmap: bỏ "tự cập nhật" khỏi "Không làm" (giữ "Ký số bộ cài"), thêm mục đã làm. Spec 3c: ghi chú dòng "Tự cập nhật" đã được thay. `ci-installer.md`: `latest.yml` và bước thử mới. `AGENTS.md`, `thiet-ke-he-thong.md`: hai module mới và quy tắc dừng thư viện trước khi chạy bộ cài. Spec này: trạng thái thành "đã làm".
- [ ] **Step 5:** `npm run check` → PASS. Commit `ci(update): đăng latest.yml và thử cập nhật thật`.
- [ ] **Step 6: Kiểm trên Windows.** Đẩy nhánh và mở PR (hỏi người dùng trước): PR đụng phần đóng gói nên `Installer` tự chạy. Đạt khi job `installer` xanh và log có các dòng `ok` của bước cập nhật. Chưa xanh thì chưa coi là xong.

Phát hành (người dùng làm sau khi vào `main`): đẩy tag, ví dụ `v0.2.0`, và cài tay bản đó một lần. Lần cập nhật thật đầu tiên từ GitHub là bản kế tiếp.
