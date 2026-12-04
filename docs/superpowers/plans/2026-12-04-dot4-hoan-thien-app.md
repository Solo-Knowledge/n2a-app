# Đợt 4: hoàn thiện app và dọn nợ (kế hoạch thi hành)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Đưa app tới mức giao cho người khác dùng: menu tiếng Việt, chặn điều hướng, thông báo hệ thống khi cửa sổ ẩn, hỏi trước khi bỏ việc đang làm, và dọn các lỗi nhỏ còn lại của review 2026-12-04.

**Architecture:** Mọi quyết định mới của tiến trình chính tách thành module thuần (`window-policy.ts`, `app-menu.ts`, `queue-notify.ts`, `image-file.ts`) có vitest, `index.ts` chỉ nối dây. Renderer thêm một hook dùng chung (`useCloseGuard`) và logic thuần vào `view.ts`. Phần lõi sửa nhỏ, từng chỗ có test đỏ trước.

**Tech Stack:** TypeScript, Electron 45, React 19, vitest, Playwright (e2e), `node:sqlite`. Không thêm phụ thuộc.

**Spec:** `docs/superpowers/specs/2026-12-04-dot4-hoan-thien-app-design.md` (mục 3 có kết quả kiểm lại từng mục; mục 5 là các quyết định D1..D16; mục 8 là câu hỏi mở).

## Global Constraints

- Văn bản người dùng (UI, CLI, docs) bằng tiếng Việt có dấu. Không emoji và không ký tự giả icon trong `*.tsx` (`src/renderer/src/style-guard.test.ts` canh); icon lấy từ `lucide-react`.
- CSP renderer giữ nguyên: `default-src 'self'; script-src 'self'; img-src 'self' data:`. Ảnh vào renderer chỉ qua `data:`.
- Ranh giới import (`src/boundaries/repo.test.ts`): `core` không import `electron` hay thư mục khác; `cli` không import app; `core/providers` không import `core/library` hay `core/ai`; không thêm phụ thuộc.
- Không có logic nghiệp vụ trong `src/main`: quy tắc đặt ở `core/library`. Module main mới phải không import `electron` (để vitest chạy được), trừ `index.ts`.
- Hợp đồng JSON của CLI (`docs/cli-json.md`) không đổi.
- Test đặt cạnh nguồn, `*.test.ts`; test không được ghi vào config thật (truyền `N2A_CONFIG_DIR` hoặc `env` tường minh).
- Lệnh kiểm: `npm run typecheck`; một file: `npx vitest run <đường dẫn>`; toàn bộ: `N2A_OUT_DIR=$(mktemp -d) npm run check`; e2e app: `npm run build:cli && npm run build:app && xvfb-run -a npm run test:e2e:app`.
- Mỗi task kết thúc bằng một commit riêng, thông điệp tiếng Việt theo mẫu repo (`fix:`, `feat:`, `docs:`).

## Thứ tự và cụm độc lập

Các cụm không phụ thuộc nhau về code; chỉ cần tránh đụng việc đợt 1-3 (bảng mục 6 của spec).

| Cụm | Nội dung | Làm khi nào |
|---|---|---|
| B | Cửa sổ chính, UX-17 (menu, điều hướng, thông báo), UX-04/05/06/08/09, FT-07 | B1-B6 làm ngay (module thuần). B7 nối dây sau khi đợt 2 (UX-01) hợp nhất. |
| A | Hộp thoại renderer: hỏi khi đóng, PA-01/02/03, IE-03/04/07/08, SD-07..09 | A1, A2, A4 làm ngay. A3, A5 và phần StoryDialog của A1 sau khi đợt 2 (popup sửa truyện) hợp nhất. |
| C | Provider/AI/ảnh: PA-08, SD-05+E2E-05, mục 7 câu 6, IE-05 | Làm ngay; rebase trên đợt 2 (đụng `http.ts`, `transfer.ts`) trước khi hợp nhất. |
| D | Nền: CB-04, slug thiết bị Windows, khôi phục `.tmp-`, FT-06 | D1, D2 ngay. D3 sau đợt 1 (`library.ts` `retryPending`). D4 chỉ nếu đợt 3 chưa lấy. |
| E | Docs, e2e, E2E-06 | Cuối cùng. |
| F | Nghiệm thu | Sau tất cả. |

## Review Focus

Năm tình huống người dùng thật dễ gặp mà spec không nêu hết (mỗi dòng có test ở task chủ):

1. Thả một file `.txt` hoặc ảnh ra vùng ngoài ô nhận file: cửa sổ không được điều hướng ra khỏi app (B1, B7 e2e).
2. Bấm Esc hoặc bấm ra ngoài hộp thoại khi đã gõ nhiều hay vừa tạo ảnh AI tốn tiền: phải hỏi, và khi đang bận (nhập, lưu) thì không đóng lúc chạy dở (A1, A4, A5).
3. Bấm đôi các nút gọi dịch vụ ngoài hay hộp thoại gốc (Tạo ảnh, Xuất, Nhập, Đặt giọng mặc định): chỉ một lần chạy, không tạo bản trùng (A2, A3, A4).
4. Tên truyện là "Con", "Nul", "Aux" (từ thường gặp trong tiếng Việt khi viết không dấu) và ảnh chọn là file khổng lồ hoặc giả ảnh (WebP đổi đuôi, file chữ đổi đuôi `.png`): không tạo thư mục hỏng trên Windows, không treo app (C2, D2).
5. Thư viện không mở được vì lý do lạ (quyền, file hỏng): hiện đúng lý do, không nói "ổ đĩa chưa cắm" (B5).

---

## Cụm B: cửa sổ chính và UX-17

### Task B1: `window-policy.ts` (chặn điều hướng, UX-05/02)

**Files:**
- Create: `src/main/window-policy.ts`, `src/main/window-policy.test.ts`

**Interfaces:**
- Produces: `isAllowedNavigation(target: string, loaded: string): boolean`; `WINDOW_OPEN_RESULT: { action: "deny" }`.

- [ ] **Step 1: Viết test đỏ** `window-policy.test.ts`: với `loaded = "file:///app/renderer/index.html"`: cho phép chính nó và cùng URL khác `#hash`; từ chối `file:///etc/passwd`, `file:///app/renderer/other.html`, `https://example.com/`, `javascript:alert(1)`, `data:text/html,x`, và chuỗi không phải URL (`"not a url"`); với `loaded = "http://localhost:5173/"` (dev): cho phép `http://localhost:5173/#x`, từ chối `http://localhost:5173.evil.com/` và `http://localhost:5174/`. `WINDOW_OPEN_RESULT` bằng `{ action: "deny" }`.
- [ ] **Step 2: Chạy** `npx vitest run src/main/window-policy.test.ts`. Mong đợi: FAIL (module chưa có).
- [ ] **Step 3: Cài `isAllowedNavigation`**: parse cả hai bằng `new URL` (lỗi parse thì `false`); nếu `loaded` là `file:` thì so `href` bỏ phần hash; ngược lại so `origin` (không dùng `startsWith`).
- [ ] **Step 4: Chạy lại test.** Mong đợi: PASS.
- [ ] **Step 5: Commit** `feat: chính sách điều hướng cho cửa sổ chính`.

### Task B2: `app-menu.ts` (menu tiếng Việt, UX-17)

**Files:**
- Create: `src/main/app-menu.ts`, `src/main/app-menu.test.ts`

**Interfaces:**
- Produces: `type MenuSpec = { type: "separator" } | { label: string; role?: string; accelerator?: string; action?: "about" | "hide" | "quit"; submenu?: MenuSpec[] }`; `appMenu(o: { packaged: boolean }): MenuSpec[]`.

- [ ] **Step 1: Test đỏ** (`app-menu.test.ts`): (a) nhãn cấp một đúng thứ tự `["Tệp", "Chỉnh sửa", "Xem", "Cửa sổ", "Trợ giúp"]`; (b) mọi mục không phải separator có `label` không rỗng ở mọi cấp (để role không rơi về tiếng Anh); (c) với `packaged: true` không có `role` nào thuộc `reload`, `forceReload`, `toggleDevTools`; với `packaged: false` có cả ba; (d) menu Trợ giúp có mục `label: "Giới thiệu n2a"` với `action: "about"`; (e) Tệp có `action: "hide"` ("Thu về khay") và `action: "quit"` ("Thoát"); (f) Chỉnh sửa có đủ roles `undo`, `redo`, `cut`, `copy`, `paste`, `selectAll` (phản mục tiêu: không mất Ctrl+C/V).
- [ ] **Step 2: Chạy** `npx vitest run src/main/app-menu.test.ts`. Mong đợi: FAIL.
- [ ] **Step 3: Cài `appMenu`** theo D1 của spec. Xem: Phóng to (`zoomIn`), Thu nhỏ (`zoomOut`), Cỡ chữ gốc (`resetZoom`), Toàn màn hình (`togglefullscreen`); chỉ khi `!packaged` thêm "Tải lại" (`reload`) và "Công cụ nhà phát triển" (`toggleDevTools`). Cửa sổ: Thu nhỏ (`minimize`), Đóng (`close`).
- [ ] **Step 4: Chạy lại test.** Mong đợi: PASS.
- [ ] **Step 5: Commit** `feat: menu tiếng Việt, bỏ Reload và DevTools ở bản đóng gói`.

### Task B3: `queue-notify.ts` (thông báo khi cửa sổ ẩn, UX-17)

**Files:**
- Create: `src/main/queue-notify.ts`, `src/main/queue-notify.test.ts`

**Interfaces:**
- Consumes: `QueueEvent` từ `../core/library/index` (`worker.ts:15-23`).
- Produces: `queueNotification(e: QueueEvent, o: { windowHidden: boolean; labelOf: (provider: string) => string }): { title: string; body: string } | null`.

- [ ] **Step 1: Test đỏ**: (a) `windowHidden: false` luôn trả `null` với mọi sự kiện; (b) `queue-paused` với `reason: "c-abc123"` và `labelOf` trả `"Gateway nhà"` cho kết quả `title: "n2a: hàng chờ đã dừng"` và `body` chứa `"Gateway nhà"`; `reason: "tay"` trả `null`; (c) `stopped` `{done: 3, failed: 1, jobs: 1, paused: false, pauseReason: null, edgeBlocked: false, interrupted: false, lostLock: false}` cho `title: "n2a: hàng chờ đã xong"` và `body` chứa `"3 chương"` và `"1 chương lỗi"`; `failed: 0` thì body không nhắc lỗi; (d) `stopped` với `done + failed === 0`, hoặc `paused`, `interrupted` hoặc `lostLock` true thì `null` (tránh thông báo đôi sau `queue-paused`, và khi app đang thoát); (e) các sự kiện khác (`progress`, `chapter-done`...) trả `null`.
- [ ] **Step 2: Chạy** `npx vitest run src/main/queue-notify.test.ts`. Mong đợi: FAIL.
- [ ] **Step 3: Cài `queueNotification`** theo D4.
- [ ] **Step 4: Chạy lại test.** Mong đợi: PASS.
- [ ] **Step 5: Commit** `feat: quy tắc thông báo khi hàng chờ dừng hoặc xong`.

### Task B4: `invoke` an toàn và phát "changed" khi lỗi (UX-05, UX-04)

**Files:**
- Modify: `src/main/controller.ts:240-256` (`invoke`)
- Test: `src/main/controller.test.ts`

- [ ] **Step 1: Test đỏ** (trong `controller.test.ts`, theo kiểu các test `invoke` sẵn có): (a) `ctl.invoke("constructor", [])`, `invoke("toString", [])`, `invoke("hasOwnProperty", ["x"])` đều trả `{ ok: false, error: { code: "InputError", message: "Lệnh không hợp lệ: ..." } }`; (b) UX-04: dựng provider TTS đã lưu, ép `removeCustomProvider` lỗi (làm file `config.json` không ghi được hoặc dùng cách ép lỗi sẵn có trong test provider), gọi `invoke("removeProvider", [id])` khi có truyện dùng nó: kết quả `ok: false` **và** `events` có thêm một `{ type: "changed" }`; (c) một lệnh thuộc `READS` lỗi (ví dụ `story` với slug không có) **không** phát "changed".
- [ ] **Step 2: Chạy** `npx vitest run src/main/controller.test.ts -t "invoke"`. Mong đợi: FAIL ở (a) và (b).
- [ ] **Step 3: Sửa `invoke`**: dùng `Object.hasOwn(this.api, name)` trước khi lấy hàm; trong `catch`, nếu `!READS.has(name)` thì `this.deps.emit({ type: "changed" })` và `void this.tick()` trước khi trả lỗi.
- [ ] **Step 4: Chạy lại cả `src/main/controller.test.ts`.** Mong đợi: PASS.
- [ ] **Step 5: Commit** `fix: invoke chỉ nhận lệnh của api và báo đã đổi cả khi lỗi dở dang`.

### Task B5: Trạng thái `failed` khi mở thư viện lỗi (UX-06)

**Files:**
- Modify: `src/shared/ipc.ts:12-17` (thêm biến thể), `src/main/controller.ts:113-133` (`tryOpen`), `src/renderer/src/Setup.tsx`
- Test: `src/main/controller.test.ts`

**Interfaces:**
- Produces: `AppState` thêm `{ kind: "failed"; path: string; message: string }`. `retryOpen` thử lại cả `failed`.

- [ ] **Step 1: Test đỏ**: (a) thư mục có `library.db` nhưng `openLibrary` ném lỗi thường (dùng `openError` có sẵn trong test hoặc ghi rác vào `library.db`): `ctl.state` là `{ kind: "failed", path, message }` với `message` chứa lý do gốc, không phải `missing`; (b) khi `retryPending` ném sau khi mở, `ctl.library` là `null` (đã đóng) và `state.kind === "failed"`; (c) `LibraryTooNew` vẫn là `too-new`; thiếu `library.db` vẫn là `missing`; (d) `retryOpen()` từ `failed` thử mở lại.
- [ ] **Step 2: Chạy** `npx vitest run src/main/controller.test.ts -t "failed"`. Mong đợi: FAIL.
- [ ] **Step 3: Sửa `tryOpen`**: trong `catch`, đóng và đặt `this.library = null` nếu đã gán; `LibraryTooNew` thì `too-new`, ngược lại `failed` với `message` là `(e as Error).message`. Sửa `retryOpen` (dòng 160-163) nhận thêm `failed`. Trong `Setup.tsx` thêm khối cho `failed` (tiêu đề "Không mở được thư viện ở {path}", dòng lý do, nút Thử lại) và nút Thử lại hiện cho cả `failed`.
- [ ] **Step 4: Chạy** `npx vitest run src/main/controller.test.ts` và `npm run typecheck`. Mong đợi: PASS.
- [ ] **Step 5: Commit** `fix: báo đúng lý do khi mở thư viện lỗi thay vì "ổ đĩa chưa cắm"`.

### Task B6: Không khởi động worker khi đang đổi thư viện; hạn chót khi thoát (FT-07, UX-08)

**Files:**
- Modify: `src/main/controller.ts` (`WorkerHandle` dòng 24, `shutdown` 84-90, `tryOpen`, `chooseLibrary` 135-157, `tick` 205-224, `stopWorker` 190-197)
- Test: `src/main/controller.test.ts`

**Interfaces:**
- Produces: `WorkerHandle = { stop(): void; kill?(): void; exited: Promise<void> }`; `ControllerDeps.shutdownMs?: number` (mặc định 10_000); cờ riêng `switching: boolean`.

- [ ] **Step 1: Test đỏ**: (a) FT-07: dùng worker giả có `stop` kết thúc chậm (resolve sau 100 ms); bắt đầu `chooseLibrary(thưMụcMới)` rồi trong lúc `await stopWorker`, gọi `ctl.tick()`: `launches` không tăng. (b) UX-08: worker giả có `stop` không bao giờ kết thúc và `kill` đánh dấu rồi resolve `exited`; `new Controller({ ..., shutdownMs: 50 })`, `await ctl.shutdown()` xong trong dưới 2 giây và `kill` đã được gọi; worker bình thường (kết thúc sau `stop`) thì `kill` không được gọi.
- [ ] **Step 2: Chạy** `npx vitest run src/main/controller.test.ts -t "worker"`. Mong đợi: FAIL (a) lẫn (b).
- [ ] **Step 3: Cài**: `switching` đặt `true` ở đầu `tryOpen`/`chooseLibrary` và về `false` trong `finally`; `tick` thoát sớm khi `switching`. `stopWorker(limitMs?)` dùng `Promise.race([w.exited, timeout])`, hết hạn thì gọi `w.kill?.()` rồi `await w.exited.catch`. `shutdown` truyền `shutdownMs`. Trong `index.ts` `launchWorker` thêm `kill: () => child.kill()` (làm ở B7 nếu `index.ts` đang bị đợt 2 giữ; ở bước này chỉ kiểu và controller).
- [ ] **Step 4: Chạy cả `src/main/controller.test.ts`.** Mong đợi: PASS.
- [ ] **Step 5: Commit** `fix: không chạy worker giữa lúc đổi thư viện; thoát có hạn chót 10 giây`.

### Task B7: Nối dây trong `index.ts` (menu, điều hướng, thông báo, khởi động) và e2e

**Files:**
- Modify: `src/main/index.ts` (làm **sau** khi đợt 2 hợp nhất: UX-01 sửa `launchWorker` và `message` ở dòng 69-85)
- Modify: `scripts/e2e/app.mjs`

**Interfaces:**
- Consumes: `isAllowedNavigation`, `WINDOW_OPEN_RESULT` (B1); `appMenu`, `MenuSpec` (B2); `queueNotification` (B3); `WorkerHandle.kill` (B6).

- [ ] **Step 1: Viết bước e2e đỏ** trong `scripts/e2e/app.mjs`, trước phần thoát: (a) `app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map((i) => i.label))` bằng `["Tệp", "Chỉnh sửa", "Xem", "Cửa sổ", "Trợ giúp"]`; (b) điều hướng: `page.evaluate(() => { location.href = "file:///etc/hosts"; })` rồi `page.url()` không đổi và cửa sổ vẫn có `.app`; `page.evaluate(() => window.open("https://example.com"))` không tạo thêm cửa sổ (`app.windows().length === 1`); (c) thả file ngoài ô nhận: gửi `DragEvent("drop")` có `File` lên `document.body`, URL không đổi; (d) chỉ còn một cửa sổ sau khi khởi chạy lần hai cùng `userData` (tiến trình mới thoát ngay).
- [ ] **Step 2: Chạy e2e** (lệnh trong Global Constraints). Mong đợi: FAIL ở (a) và (b).
- [ ] **Step 3: Sửa `createWindow`/khởi động**:
  - `Menu.setApplicationMenu(Menu.buildFromTemplate(toTemplate(appMenu({ packaged: app.isPackaged }))))` trước `createWindow` (chuyển `action` thành `click`: `about` gọi `app.showAboutPanel()`, `hide` gọi `win?.hide()`, `quit` gọi `quitApp()`); `setAboutPanelOptions` thêm `iconPath` (cùng đường `assets/icon.png`/`resourcesPath` như tray) và `credits`.
  - `webPreferences.devTools: !app.isPackaged`.
  - `app.on("web-contents-created", (_e, c) => { c.on("will-navigate", (ev, url) => { if (!isAllowedNavigation(url, c.getURL())) ev.preventDefault(); }); c.setWindowOpenHandler(() => WINDOW_OPEN_RESULT); })`.
  - Thông báo: trong `emit` (dòng 106-110), với `e.type === "queue"` gọi `queueNotification(e.event, { windowHidden: !win || !win.isVisible() || win.isMinimized(), labelOf })` (`labelOf` đọc nhãn qua `readCustomProvider(id)?.label ?? id`); nếu khác null và `Notification.isSupported()` thì hiện, `on("click", showWindow)`. Nếu đợt 2 đã thêm sự kiện worker chết thì nối vào đây (Q4 của spec), nếu chưa thì để nguyên.
  - UX-09: `let ready = false; let wantShow = false;`; `showWindow` trước `ready` chỉ đặt `wantShow = true`; `createWindow` đầu hàm `if (win && !win.isDestroyed()) return`; trong `whenReady` sau `createWindow()` đặt `ready = true` và nếu `wantShow` thì `showWindow()`.
  - `launchWorker` trả thêm `kill: () => child.kill()`.
- [ ] **Step 4: Chạy** `npm run typecheck`, rồi e2e. Mong đợi: PASS; xác nhận bằng mắt một lần trên máy có màn hình: menu bản dev có "Xem > Tải lại"; chạy `npm run package:win` (hoặc `npx electron-builder --dir`) nếu có thể và xác nhận không có mục đó (không thể tự động hoá: ghi vào báo cáo nghiệm thu F1).
- [ ] **Step 5: Commit** `feat: menu tiếng Việt, chặn điều hướng, thông báo hệ thống, một cửa sổ khi mở lần hai`.

---

## Cụm A: hộp thoại renderer

### Task A1: `useCloseGuard` và hỏi khi đóng (UX-17)

**Files:**
- Modify: `src/renderer/src/ui.tsx` (thêm hook cạnh `useUi`), `src/renderer/src/view.ts`, `src/renderer/src/view.test.ts`
- Modify (áp dụng): `ProviderDialog.tsx`, `ImageProviderDialog.tsx`, `CoverDialog.tsx`, `StoryScreen.tsx` (`ChapterEditor`), `StoryDialog.tsx` (**sau đợt 2**)

**Interfaces:**
- Produces: `useCloseGuard(dirty: boolean, message: string): (close: () => void) => void` (gọi `confirm(message, "Bỏ thay đổi")`, đồng ý thì gọi `close`; không dirty thì gọi `close` ngay; không mở hai hộp xác nhận cùng lúc). Trong `view.ts`: `storyFormDirty(a: StoryFormState, b: StoryFormState): boolean`, `closeMessage(kind: "story" | "provider" | "chapter" | "cover", o?: { images?: number; running?: boolean; aiThumb?: boolean }): string`.

- [ ] **Step 1: Test đỏ** trong `view.test.ts`: `storyFormDirty` trả `false` khi mọi trường bằng giá trị đầu (kể cả `rate` `""` so với `null` đã chuẩn hoá), `true` khi đổi tên, mô tả, URL, giọng, tốc độ, chọn `thumb` hoặc `bg`, hoặc có `aiThumb`; `closeMessage("cover", { images: 2 })` nhắc "2 ảnh" và chữ "mất"; `closeMessage("cover", { running: true })` nhắc yêu cầu đang chạy sẽ bị huỷ; `closeMessage("story", { aiThumb: true })` nhắc ảnh AI vừa tạo.
- [ ] **Step 2: Chạy** `npx vitest run src/renderer/src/view.test.ts`. Mong đợi: FAIL.
- [ ] **Step 3: Cài** hai hàm thuần và hook. `Modal.onClose` của các hộp gọi `guard(close)` (Esc, bấm nền, nút Huỷ cùng đi qua). Bỏ qua khi `busy`. `ProviderDialog`/`ImageProviderDialog`: `dirty` có sẵn. `CoverDialog`: dirty khi `images.length > 0 || running`. `ChapterEditor`: dirty khi `title !== chapter.title || (text !== undefined && text !== data?.text)`. `StoryDialog`: dirty bằng `storyFormDirty` hoặc `aiThumb !== null`.
- [ ] **Step 4: Chạy** `npx vitest run src/renderer` và `npm run typecheck`. Mong đợi: PASS.
- [ ] **Step 5: Thêm bước e2e** vào `app.mjs`: mở "Sửa chương", gõ thêm chữ, bấm Esc: thấy hộp "Xác nhận" với chữ "Bỏ thay đổi"; bấm "Huỷ" thì hộp sửa còn nguyên chữ; Esc lần nữa rồi "Bỏ thay đổi" thì hộp đóng. Mở hộp mà không gõ gì rồi Esc: đóng ngay, không hỏi (phản mục tiêu). Chạy e2e. Mong đợi: PASS.
- [ ] **Step 6: Commit** `feat: hỏi trước khi đóng hộp thoại đã có thay đổi hoặc ảnh AI vừa tạo`.

### Task A2: Provider mới không bị tạo trùng (PA-01)

**Files:**
- Modify: `src/renderer/src/ProviderDialog.tsx:98-121` (`save`), `:144-151` (`makeDefault`)
- Modify: `src/renderer/src/view.ts` (+ `view.test.ts`)
- Modify: `scripts/e2e/app.mjs`

**Interfaces:**
- Produces: `providerSaveMode(o: { id: string | null; hadSaved: boolean }): "create" | "update"` trong `view.ts`.

- [ ] **Step 1: Test đỏ** `view.test.ts`: `providerSaveMode({ id: null, hadSaved: false })` là `"create"`; `{ id: "c-abc123", hadSaved: false }` (provider mới đã tạo lần đầu trong hộp này) là `"update"`; `{ id: "c-abc123", hadSaved: true }` là `"update"`.
- [ ] **Step 2: Chạy** `npx vitest run src/renderer/src/view.test.ts`. Mong đợi: FAIL.
- [ ] **Step 3: Cài** `providerSaveMode` (`id === null` thì `create`, còn lại `update`). Trong `save`, dùng nó thay cho điều kiện `id && provider?.values`: nhánh `update` lấy `voices` đã lưu từ `provider?.values?.voices ?? lastSaved.current` (một `useRef` ghi `draft.voices` sau mỗi lần lưu thành công) để cảnh báo `removedVoicesWarning`. Sau mỗi lần lưu, cập nhật `lastSaved` và đặt `dirty` theo so sánh với form vừa lưu (thay `start` bằng state `baseline`), để `makeDefault` lần hai không lưu lại.
- [ ] **Step 4: e2e đỏ rồi xanh**: thêm vào `app.mjs` đoạn "Thêm provider mới, Kiểm tra kết nối, chọn giọng, bấm 'Đặt giọng đã chọn làm mặc định', Huỷ ở hộp đổi giọng, bấm 'Đặt giọng đã chọn làm mặc định' lần nữa, Huỷ, rồi Lưu": đếm hàng `[data-provider]` trong nhóm TTS đúng bằng số trước khi thêm cộng 1 (không phải cộng 2 hoặc 3). Chạy e2e trước khi sửa: FAIL; sau khi sửa: PASS.
- [ ] **Step 5: Commit** `fix: provider mới chỉ tạo một lần dù đặt giọng mặc định rồi huỷ`.

### Task A3: Mô tả AI không ghi đè chữ đang gõ; bấm đôi "Tạo ảnh" (PA-02, PA-03) *(sau đợt 2)*

**Files:**
- Modify: `src/renderer/src/StoryDialog.tsx:137-163` (`summarize`), `src/renderer/src/CoverDialog.tsx:59-86,135-145`
- Modify: `src/renderer/src/view.ts` (+ test), `scripts/e2e/app.mjs`

**Interfaces:**
- Produces: `summaryAction(o: { descAtStart: string; descNow: string }): "replace" | "ask" | "keep"` trong `view.ts`: `descNow` rỗng thì `replace`; `descNow !== descAtStart` hoặc khác rỗng thì `ask`; không bao giờ `replace` khi người dùng gõ thêm mà không hỏi.

- [ ] **Step 1: Test đỏ** `view.test.ts`: `{descAtStart:"", descNow:""}` là `replace`; `{descAtStart:"", descNow:"abc"}` là `ask` (gõ trong lúc chờ); `{descAtStart:"x", descNow:"x"}` là `ask`; `{descAtStart:"x", descNow:""}` là `replace`.
- [ ] **Step 2: Chạy** test. Mong đợi: FAIL.
- [ ] **Step 3: Cài** `summaryAction`; trong `summarize` dùng `descRef` (cập nhật mỗi lần render) để đọc `descNow` **sau** `await`, hỏi khi `ask`. `CoverDialog`: nút "Huỷ tạo ảnh" `disabled` trong 700 ms đầu sau khi bắt đầu (state `armed` bật bằng `setTimeout`, dọn khi unmount), `generate` thoát nếu `live.current !== null`.
- [ ] **Step 4: e2e**: dùng `FakeImageGenerator` sẵn có (có độ trễ qua `imageGate` ở test controller, trong e2e thì `N2A_PROVIDER=fake` chạy rất nhanh: nếu ảnh trả về trước 700 ms thì nút không còn). Bước e2e: bấm đôi (`click({ clickCount: 2 })`) "Tạo ảnh"; mong đợi có ảnh trong lưới `Ảnh đã tạo` và không có toast lỗi. Với tóm tắt: gõ "abc" vào Mô tả ngay sau khi bấm "Tóm tắt từ các chương" và mong đợi thấy hộp "Thay mô tả hiện tại bằng bản tóm tắt?".
- [ ] **Step 5: Commit** `fix: tóm tắt AI không ghi đè mô tả đang gõ; bấm đôi Tạo ảnh không huỷ yêu cầu`.

### Task A4: Hộp nhập/xuất cài đặt (IE-03, IE-04, IE-07, IE-08)

**Files:**
- Modify: `src/renderer/src/ImportSettingsDialog.tsx`, `src/renderer/src/SettingsScreen.tsx:72-81`, `src/renderer/src/view.ts` (+ test)
- Modify: `src/core/providers/transfer.ts:199-212` (`ProviderChange`), `:262-282` (`planFromConfig`), `src/core/providers/transfer.test.ts`

**Interfaces:**
- Produces: `ProviderChange` thêm `before: { baseUrl: string; extra: Record<string, unknown> } | null` (`null` khi `add`/`same`) ; `view.ts`: `importDefaultsNote(d: { changed: boolean; autoJob: boolean; currentAutoJob?: boolean }): string`, `importChangeNote` mở rộng nhận `before`/`baseUrl`/`extra` và thêm dòng "Địa chỉ cũ: …" và "Tham số thêm: … thành …".

- [ ] **Step 1: Test đỏ**: (a) `transfer.test.ts`: kế hoạch cập nhật có `before.baseUrl` là địa chỉ trên máy và `before.extra` là extra trên máy; `add` có `before === null`. (b) `view.test.ts`: `importChangeNote` cho update đổi `baseUrl` có dòng chứa địa chỉ cũ; đổi `extra` có dòng chứa JSON mới; `importDefaultsNote` nhắc "tự tạo job" bật hay tắt khi `autoJob` đổi. Phiên bản cũ của test `importChangeNote` (không có `before`) vẫn xanh.
- [ ] **Step 2: Chạy** `npx vitest run src/core/providers/transfer.test.ts src/renderer/src/view.test.ts`. Mong đợi: FAIL.
- [ ] **Step 3: Cài** theo Interfaces. Hộp nhập hiện `plan.defaults.autoJob` bằng `importDefaultsNote`; khi `busy` thì `Modal.onClose` không làm gì (IE-03: không cho Esc/nền đóng lúc đang áp dụng; nút Huỷ `disabled`).
- [ ] **Step 4: IE-04**: trong `SettingsScreen`, cờ `fileBusy` (state) bao `exportFile` và `importFile` (bỏ qua nếu đang chạy, nút `disabled`, trả về trong `finally`).
- [ ] **Step 5: e2e**: stub hộp thoại gốc (`app.evaluate(({dialog}) => { dialog.showOpenDialog = async () => ({canceled:false, filePaths:[tệp]}) })` như review mục 5.2); bấm đôi "Nhập cài đặt..." và đếm số lần stub được gọi bằng đúng 1.
- [ ] **Step 6: Chạy** các test và e2e; **Commit** `fix: hộp nhập/xuất không mở đôi, không đóng khi đang áp dụng, hiện đủ thay đổi`.

### Task A5: Popup sửa truyện còn lại (SD-07, SD-08, SD-09) *(sau đợt 2)*

**Files:**
- Modify: `src/renderer/src/StoryDialog.tsx` (`submit` 219-251, `ImagePick` 43-75, `useImageData` 78-94)
- Test: `src/renderer/src/view.test.ts`; e2e `scripts/e2e/app.mjs`

- [ ] **Step 1: Test đỏ** (`view.ts`): `imageDataError(code: string | null): string | null` đổi lỗi của `imageData` thành câu tiếng Việt cho người dùng ("WebP chưa được hỗ trợ, hãy đổi sang PNG hoặc JPG", "Ảnh lớn hơn 25 MB", "Không đọc được ảnh"); `null` khi không lỗi. Test từng nhánh. (Thông điệp lỗi thật đến từ C2.)
- [ ] **Step 2: Chạy** test. Mong đợi: FAIL.
- [ ] **Step 3: Cài**:
  - SD-07: `submit` đầu hàm thoát nếu `busy`; `close` (Esc, Huỷ, nền) không làm gì khi `busy`.
  - SD-08: `useImageData` trả `{ url, error }`; `error` lấy từ lời nhắn của `imageData` bị từ chối; hiện dưới ô (`<p className="error">`) và `ImagePick` coi như chưa chọn (nút Lưu không gửi `thumbnail` hỏng).
  - SD-09: `ImagePick` có `onClear` (nút "Bỏ chọn" chỉ khi `value`); bỏ ảnh AI thì `dropAiThumb`.
- [ ] **Step 4: e2e**: ghi một file chữ tên `x.png` và một WebP giả tên `x.jpg` (12 byte đầu `RIFF....WEBP`), chọn bằng stub `pickImage`: thấy lỗi nằm dưới ô, không có `<img>` preview; "Bỏ chọn" làm ô về "chưa chọn"; bấm "Lưu" hai lần liên tiếp chỉ gửi một `setStory` (đếm qua `UPDATE` số lần không đổi: kiểm bằng toast "Đã lưu truyện." xuất hiện đúng một lần).
- [ ] **Step 5: Commit** `fix: popup sửa truyện không đóng giữa lúc lưu, báo ảnh không dùng được, cho bỏ ảnh đã chọn`.

---

## Cụm C: provider, AI, ảnh

### Task C1: Trần kích thước khi tải phản hồi (PA-08)

**Files:**
- Modify: `src/core/providers/http.ts:62-93` (`requestBytes`, `requestJson`), `src/core/providers/openai-compatible-image.ts:34-64`
- Test: `src/core/providers/http.test.ts` (tạo nếu chưa có), `src/core/providers/openai-compatible-image.test.ts`

**Interfaces:**
- Produces: `requestBytes(fetchFn, label, url, init, signal?, timeoutMs?, maxBytes?: number): Promise<Uint8Array>` và `requestJson<T>(..., maxBytes?)`. Quá trần ném `PermanentProviderError` với `"<label>: phản hồi lớn hơn <N> MB"`.

- [ ] **Step 1: Test đỏ**: (a) `fetch` giả trả `Response` có header `content-length: 157286400` và body đếm số khối đã đọc: `requestBytes(..., maxBytes: 20 * 1024 * 1024)` bị từ chối và số khối đã đọc là 0; (b) không có `content-length`, body stream 100 khối 1 MB: bị từ chối và đã đọc không quá 21 khối (dừng giữa chừng, `cancel()` được gọi); (c) body 1 MB với trần 2 MB trả đủ byte; (d) `maxBytes` bỏ trống giữ hành vi cũ; (e) `OpenAICompatibleImage.generate` với đáp án `url` trỏ ảnh 150 MB bị từ chối với chữ "20 MB" và không tải nốt; đáp án JSON `b64_json` lớn hơn `ceil(20 MB * 4 / 3) + 1 KB` cũng bị từ chối.
- [ ] **Step 2: Chạy** `npx vitest run src/core/providers`. Mong đợi: FAIL (a)-(e).
- [ ] **Step 3: Cài** theo D7 (đọc `res.body.getReader()`, cộng dồn, ngưng khi vượt). `download` truyền `MAX_IMAGE_BYTES`; gọi `requestJson` của `generate` truyền trần JSON. Giữ nguyên kiểm tra cũ ở `download` làm lưới phụ.
- [ ] **Step 4: Chạy** `npx vitest run src/core/providers src/core/library/gateway.test.ts`. Mong đợi: PASS.
- [ ] **Step 5: Commit** `fix: dừng tải khi phản hồi ảnh vượt trần thay vì tải hết rồi mới báo`.

### Task C2: `image-file.ts` cho preview ảnh (SD-05, E2E-05, SD-08)

**Files:**
- Create: `src/main/image-file.ts`, `src/main/image-file.test.ts`
- Modify: `src/main/api.ts:37-40` (bỏ `dataUrlOf`/`MIME`), `:186-215` (`thumbnail`, `storyBackground`, `imageData`), `:265-274` (`generateCovers`)

**Interfaces:**
- Produces: `MAX_PREVIEW_BYTES = 25 * 1024 * 1024`; `readImageDataUrl(file: string, maxBytes?: number): Promise<string>` ném `InputError` (`"Ảnh phải là JPG, PNG hoặc GIF."`, `"Ảnh lớn hơn 25 MB."`, `"WebP chưa được hỗ trợ, hãy đổi sang PNG hoặc JPG."`, `"Không đọc được ảnh."`); `dataUrlOrNull(file: string): Promise<string | null>` cho các ảnh của thư viện.

- [ ] **Step 1: Test đỏ** (`image-file.test.ts`, thư mục tạm): PNG thật 1×1 trả `data:image/png;base64,`; JPEG (`ff d8 ff ...`) và GIF (`GIF89a`) tương ứng; file `.png` chứa chữ bị từ chối "Không đọc được ảnh"; WebP đổi tên `.jpg` bị từ chối đúng câu WebP; đuôi `.txt` bị từ chối; thư mục tên `x.png` bị từ chối; file lớn hơn `maxBytes` (đặt trần 1 KB trong test) bị từ chối **trước khi đọc** (kiểm bằng file sparse `truncate` 2 GB: test xong trong dưới 1 giây); symlink `.png` tới PNG thật vẫn đọc được; symlink `.png` tới file chữ bị từ chối; (Linux) symlink `.png` tới `/dev/zero` bị từ chối nhanh (không phải file thường). `dataUrlOrNull` trả `null` cho file thiếu và file quá trần.
- [ ] **Step 2: Chạy** `npx vitest run src/main/image-file.test.ts`. Mong đợi: FAIL.
- [ ] **Step 3: Cài**: `stat` (theo symlink) trước, `isFile()` và `size` kiểm trước khi đọc, rồi đọc và so magic bytes (dùng `detectImageFormat` cho PNG/JPEG/WebP, thêm nhận GIF `GIF87a`/`GIF89a`). `api.ts` gọi hai hàm này; xoá `dataUrlOf` cũ.
- [ ] **Step 4: Chạy** `npx vitest run src/main` và `npm run typecheck`. Mong đợi: PASS (kể cả test `imageData` cũ trong `controller.test.ts`).
- [ ] **Step 5: Commit** `fix: giới hạn kích thước và kiểm nội dung ảnh xem trước`.

### Task C3: Sửa `baseUrl` không mang key cũ sang địa chỉ mới (mục 7 câu 6a)

**Files:**
- Modify: `src/core/providers/config.ts` (thêm `sameAddress`), `src/core/providers/transfer.ts:219,230,272` (dùng nó), `src/main/api.ts:136-147` (`formConfig`)
- Modify: `src/renderer/src/CustomFields.tsx:69-95`, `ProviderDialog.tsx`, `ImageProviderDialog.tsx` (truyền `savedBaseUrl`)
- Test: `src/core/providers/config.test.ts`, `src/main/controller.test.ts`

**Interfaces:**
- Produces: `sameAddress(a: string, b: string): boolean` (cắt khoảng trắng và `/` cuối); `CustomFields` thêm prop `savedBaseUrl?: string`.

- [ ] **Step 1: Test đỏ**: (a) `sameAddress("http://x/v1/", "http://x/v1 ")` là true, `("http://x/v1","http://y/v1")` false; (b) `controller.test.ts`: lưu provider có key `K` ở `http://a/v1`, gọi `saveProvider(id, { ...form, baseUrl: "http://b/v1", apiKey: "" })`: entry sau đó có `apiKey === ""`; cùng `baseUrl` (kể cả thêm `/`) giữ `K`; gõ key mới thì key mới thắng; `clearKey` vẫn xoá; (c) `testProvider(id, "tts", { baseUrl: "http://b/v1", apiKey: "" })` dựng provider (qua `created[]` của test) với `apiKey === ""` chứ không phải `K`.
- [ ] **Step 2: Chạy** `npx vitest run src/core/providers/config.test.ts src/main/controller.test.ts -t "baseUrl|sameAddress"`. Mong đợi: FAIL.
- [ ] **Step 3: Cài** theo D13; trong `formConfig` giữ `saved.apiKey` chỉ khi `sameAddress(saved.baseUrl, s("baseUrl"))`. `CustomFields`: khi `hasKey && !clearKey && form.apiKey === "" && savedBaseUrl !== undefined && !sameAddress(savedBaseUrl, form.baseUrl)` hiện `<span className="warn-text field-note">Địa chỉ đã đổi: key đã lưu sẽ bị bỏ, hãy nhập key cho địa chỉ mới.</span>` (không emoji). Cập nhật placeholder "để trống = giữ key cũ" chỉ khi cùng địa chỉ.
- [ ] **Step 4: Chạy** các test liên quan và `npx vitest run src/core/providers/transfer.test.ts` (không hồi quy). Mong đợi: PASS.
- [ ] **Step 5: Commit** `fix: đổi địa chỉ provider thì bỏ key cũ, giống nhập cài đặt`.

### Task C4: Báo "chỉ tạo được k/n ảnh" (mục 7 câu 6b)

**Files:**
- Modify: `src/core/ai/types.ts:11-14`, `src/core/ai/gateway.ts:16-28`, `src/core/library/library.ts:780-806` (`generateCovers`), `src/main/api.ts:265-274`, `src/renderer/src/CoverDialog.tsx:59-79`, `src/cli/library-cli.ts:183`
- Test: `src/core/library/gateway.test.ts`, `src/core/library/ai.test.ts`, `src/main/controller.test.ts`

**Interfaces:**
- Produces: `ImageProvider.generate(prompt, opts: { count; signal?; onPartial?: (reason: string) => void })`; `Library.generateCovers(...)` trả `{ files: string[]; warnings: string[] }`; `api.generateCovers` trả `{ images, warning: string | null }`.

- [ ] **Step 1: Test đỏ**: (a) `GatewayImageProvider` với generator ảnh 2 lỗi: gọi `onPartial` đúng một lần với lý do chứa thông điệp lỗi và vẫn trả ảnh 1; lỗi ở ảnh đầu vẫn ném; (b) `Library.generateCovers({count: 3})` khi provider trả 3 ảnh nhưng một ảnh hỏng: `warnings` có đúng một câu `"Chỉ tạo được 2/3 ảnh"` kèm lý do; trả đủ thì `warnings` rỗng; (c) `api.generateCovers` đưa câu đó vào `warning`; (d) CLI `story cover --json` vẫn in `{ slug, prompt, files, used }` đúng hợp đồng (không thêm khoá), cảnh báo đi stderr.
- [ ] **Step 2: Chạy** `npx vitest run src/core/library/gateway.test.ts src/core/library/ai.test.ts src/main/controller.test.ts src/cli`. Mong đợi: FAIL.
- [ ] **Step 3: Cài** theo D8. `CoverDialog`: sau `generateCovers`, nếu `r.warning` thì `notify(r.warning, "warn")`.
- [ ] **Step 4: Chạy** các test trên cùng `npm run typecheck`. Mong đợi: PASS.
- [ ] **Step 5: Commit** `feat: báo khi chỉ tạo được một phần số ảnh bìa đã xin`.

### Task C5: Xem trước nhập dừng ở config.json hỏng (IE-05)

**Files:**
- Modify: `src/core/user-config.ts:53-60` (xuất `readUserConfigStrict`), `src/core/providers/transfer.ts:333-336` (`planProviderImport`)
- Test: `src/core/providers/transfer.test.ts`, `src/main/controller.test.ts`

**Interfaces:**
- Produces: `readUserConfigStrict(env?): UserConfig` ném `UserConfigError` khi file có mà không đọc hay parse được (file thiếu thì `{}`).

- [ ] **Step 1: Test đỏ**: ghi `config.json` rác vào `N2A_CONFIG_DIR`: `planProviderImport(file, env)` ném `UserConfigError`; `previewImportSettings` trả lỗi `ProcessingError` với thông điệp của `UserConfigError` (không có hộp nhập "Thêm"). File thiếu vẫn cho kế hoạch toàn "Thêm".
- [ ] **Step 2: Chạy** `npx vitest run src/core/providers/transfer.test.ts src/main/controller.test.ts -t "config"`. Mong đợi: FAIL.
- [ ] **Step 3: Cài**: `planProviderImport` dùng bản strict; `readUserConfig` giữ nguyên cho mọi chỗ khác (đọc không được làm hỏng UI).
- [ ] **Step 4: Chạy lại.** Mong đợi: PASS.
- [ ] **Step 5: Commit** `fix: xem trước nhập báo rõ khi config.json hỏng`.

---

## Cụm D: nền codebase

### Task D1: `openDb` an toàn khi hai tiến trình cùng nâng schema (CB-04)

**Files:**
- Modify: `src/core/library/store.ts:196-219`
- Test: `src/core/library/open.test.ts`

**Interfaces:**
- Produces: `migrate(db: Db, raw: DatabaseSync, knownVersion: number): void` (xuất để test), trong mỗi `tx` đọc lại `PRAGMA user_version` và bỏ qua bước đã áp.

- [ ] **Step 1: Test đỏ**: tạo DB đã ở phiên bản mới nhất bằng `openDb(path, true)`, đóng; mở lại `Db` thô và gọi `migrate(db, raw, 0)` (mô phỏng tiến trình đọc phiên bản cũ): không ném, `user_version === SCHEMA_VERSION`, dữ liệu một dòng chèn trước đó còn nguyên. Test thứ hai: `migrate(db, raw, SCHEMA_VERSION - 1)` trên DB cũ một bản chỉ áp bước cuối.
- [ ] **Step 2: Chạy** `npx vitest run src/core/library/open.test.ts`. Mong đợi: FAIL (`migrate` chưa có / ném "table already exists").
- [ ] **Step 3: Cài**: tách vòng migration ở `openDb` thành `migrate`; trong `db.tx` đọc `user_version`, nếu `>= v + 1` thì return. Đặt `busy_timeout` trước mọi `PRAGMA journal_mode` (đã có, kiểm giữ thứ tự).
- [ ] **Step 4: Chạy** `npx vitest run src/core/library`. Mong đợi: PASS. Kiểm thủ công 20 lần: `for i in $(seq 20); do rm -rf /tmp/l && (node dist/cli/n2a.js library init /tmp/l & node dist/cli/n2a.js library init /tmp/l & wait); done` không còn stack thô (đợt 3 có thể có test hai tiến trình thật: nếu có, chạy nó).
- [ ] **Step 5: Commit** `fix: hai tiến trình cùng mở thư viện mới không còn lỗi migration`.

### Task D2: Slug không trùng tên thiết bị Windows

**Files:**
- Modify: `src/core/library/naming.ts:8,12-26,44-48`
- Test: `src/core/library/naming.test.ts`

**Interfaces:**
- Produces: `isReservedName(s: string): boolean` (xuất từ `RESERVED`); `slugify` và `validateCustomSlug` dùng nó.

- [ ] **Step 1: Test đỏ**: `slugify("Con")` là `"con-truyen"`; `"NUL"`, `"Aux"`, `"COM1"`, `"lpt9"` tương tự; `slugify("Con Gái")` vẫn `"con-gai"`; `slugify("Console")` vẫn `"console"`; `validateCustomSlug("nul")` ném `InputError`, `validateCustomSlug("con-truyen")` qua; `uniqueSlug("con-truyen", taken)` vẫn đúng quy tắc hậu tố.
- [ ] **Step 2: Chạy** `npx vitest run src/core/library/naming.test.ts`. Mong đợi: FAIL.
- [ ] **Step 3: Cài** theo D14.
- [ ] **Step 4: Chạy** `npx vitest run src/core/library`. Mong đợi: PASS.
- [ ] **Step 5: Commit** `fix: slug không trùng tên thiết bị của Windows`.

### Task D3: Khôi phục `.tmp-<id>` sau khi đổi tên dang dở *(sau đợt 1)*

**Files:**
- Modify: `src/core/library/library.ts:1022-1060` (`renamePendingOf`)
- Test: `src/core/library/library.test.ts`

- [ ] **Step 1: Test đỏ** (dựng thư viện, truyện, một chương có `video_file` và file mp4/srt thật bằng cách các test đổi tên hiện có dùng): đặt `rename_pending = 1`, `wanted_file` khác `video_file`; di chuyển tay `<video_file>.mp4` và `.srt` sang `.tmp-<id>.mp4`/`.srt` trong `out/` (mô phỏng chết giữa hai bước); gọi `retryPending()`: sau đó `<wanted_file>.mp4` và `.srt` tồn tại, không còn `.tmp-*`, DB `video_file = wanted_file`, `rename_pending = 0`. Biến thể: nếu cả `<video_file>.mp4` và `.tmp-<id>.mp4` cùng tồn tại thì không ghi đè (giữ cả hai, trả cảnh báo).
- [ ] **Step 2: Chạy** `npx vitest run src/core/library/library.test.ts -t "tmp"`. Mong đợi: FAIL.
- [ ] **Step 3: Cài** bước 0 theo D15 ở đầu `renamePendingOf`.
- [ ] **Step 4: Chạy** `npx vitest run src/core/library`. Mong đợi: PASS.
- [ ] **Step 5: Commit** `fix: dọn và hoàn tất lần đổi tên dang dở khi mở thư viện`.

### Task D4: Xoá `video.mp4` trong `.work` khi publish lỗi (FT-06) *(chỉ nếu đợt 3 chưa lấy)*

**Files:**
- Modify: `src/core/library/worker.ts:291-292` (và `catch` 307-315 cho nhánh lỗi publish)
- Test: `src/core/library/jobs.test.ts`

- [ ] **Step 1: Kiểm trước**: `grep -n "video.mp4" src/core/library/worker.ts src/core/library/library.ts` và `git log --oneline -- src/core/library/worker.ts`; nếu đợt 3 đã xử lý thì bỏ qua task này và ghi vào báo cáo F1.
- [ ] **Step 2: Test đỏ**: ép `rename` ném lỗi ở publish (hook `fsOps` hoặc đường quá dài giả lập đã có trong test), chương `loi`, và `.work/<id>/video.mp4`, `.srt` không còn tồn tại trong khi các chunk âm thanh vẫn còn (cache để render lại).
- [ ] **Step 3: Chạy** `npx vitest run src/core/library/jobs.test.ts -t "publish"`. Mong đợi: FAIL.
- [ ] **Step 4: Cài**: trong nhánh `catch` thất bại, `rm` hai file đầu ra trong `work` (chỉ hai file này).
- [ ] **Step 5: Chạy lại; Commit** `fix: publish lỗi không để video lớn trong .work`.

---

## Cụm E: docs và e2e

### Task E1: Docs `n2a voices`

**Files:**
- Modify: `docs/thiet-ke-he-thong.md:64`, `README.md` (đoạn "Cách dùng", dòng 69-76)

- [ ] **Step 1: Test đỏ cho docs**: thêm vào `src/cli/main.test.ts` (hoặc file test CLI sẵn có) một test chạy `voices` với `N2A_PROVIDER=fake` không `--provider`: dòng đầu có 4 cột `provider<TAB>id<TAB>giới tính<TAB>tên`; có `--provider fake` thì 3 cột (khẳng định hành vi mà docs sắp mô tả).
- [ ] **Step 2: Chạy** `npx vitest run src/cli`. Mong đợi: PASS (hoặc sửa test cho khớp code nếu cột khác; code là sự thật).
- [ ] **Step 3: Sửa docs**: `thiet-ke-he-thong.md:64` ghi `n2a voices [--provider ID] [--lang vi] [--json]`: không `--provider` thì liệt kê giọng của mọi provider TTS và mỗi dòng bắt đầu bằng `provider<TAB>`; có `--provider` thì chỉ `id<TAB>giới tính<TAB>tên`; `--json` xem `docs/cli-json.md`. README thêm một câu tương tự ở ví dụ `n2a voices --lang vi`.
- [ ] **Step 4: Commit** `docs: n2a voices có cột provider và --json`.

### Task E2: e2e còn lại (E2E-06, E2E-02) và bước kiểm cho các mục đợt này

**Files:**
- Modify: `scripts/e2e/app.mjs:234` (và đầu file cho `userData`)

- [ ] **Step 1: E2E-06**: thay `waitForTimeout(1500)` bằng chờ điều kiện: sau khi bấm "Nghe thử", chờ nút đổi chữ thành "Dừng" hoặc trở lại "Nghe thử" (`waitFor` với giới hạn 10 giây), rồi mới kiểm không có `.toast.error`.
- [ ] **Step 2: E2E-02 (kiểm trước)**: nếu `grep -n "user-data-dir" scripts/e2e/*.mjs` đã có (đợt 1), bỏ qua; nếu chưa, thêm `--user-data-dir=<dir>/userdata` vào `args` của `electron.launch`.
- [ ] **Step 3: Chạy e2e** hai lần liên tiếp. Mong đợi: PASS cả hai lần, tổng thời gian không dài hơn trước quá 15 giây.
- [ ] **Step 4: Commit** `test: e2e bỏ chờ cố định và tách userData`.

---

## Cụm F: nghiệm thu

### Task F1: Nghiệm thu và cập nhật AGENTS.md

**Files:**
- Modify: `AGENTS.md` (mục "App (phase 3a)" và "Installer": thêm một đoạn ngắn), `docs/thiet-ke-he-thong.md` (module map: `window-policy.ts`, `app-menu.ts`, `queue-notify.ts`, `image-file.ts`)

- [ ] **Step 1: Chạy toàn bộ**: `N2A_OUT_DIR=$(mktemp -d) npm run check` rồi e2e app. Mong đợi: tất cả xanh.
- [ ] **Step 2: Kiểm tay trên máy có màn hình** (không tự động hoá được): (a) `npx electron .` (bản dev): menu tiếng Việt, có Tải lại và Công cụ nhà phát triển; (b) bản đóng gói (`npm run package:installer` trên Windows hoặc `npx electron-builder --dir`): menu tiếng Việt, **không** có hai mục đó, F12 và Ctrl+Shift+I không mở gì; (c) thu cửa sổ xuống khay, cho hàng chờ chạy xong: có thông báo hệ thống, nhấp vào mở lại cửa sổ; (d) mở app hai lần nhanh: một cửa sổ. Ghi kết quả vào mô tả merge.
- [ ] **Step 3: AGENTS.md**: thêm câu: menu và chính sách cửa sổ nằm ở `src/main/app-menu.ts`, `window-policy.ts`, `queue-notify.ts` (thuần, có test); `imageData` qua `src/main/image-file.ts` (trần 25 MB, kiểm nội dung); hộp thoại có thay đổi đi qua `useCloseGuard`.
- [ ] **Step 4: Đối chiếu spec**: duyệt mục 3 của spec, mọi dòng "Đúng" có commit tương ứng; mục chưa làm (D4, E2 bước 2, Q4) ghi rõ lý do.
- [ ] **Step 5: Commit** `docs: cập nhật AGENTS.md và module map sau đợt 4`.

---

## Tự kiểm lại

- Phủ spec: UX-17 (B2, B3, B7, A1), UX-05/02 (B1, B4, B7), UX-04 (B4), UX-06 (B5), UX-08/FT-07 (B6), UX-09 (B7), PA-01 (A2), PA-02/03 (A3), IE-03/04/07/08 (A4), IE-05 (C5), SD-07..09 (A5), SD-05/E2E-05 (C2), PA-08 (C1), mục 7 câu 6 (C3, C4), CB-04 (D1), tên thiết bị Windows (D2), "publish atomic" phần thật (D3), FT-06 (D4), docs voices (E1), E2E-06/02 (E2).
- Nhất quán tên: `isAllowedNavigation`, `WINDOW_OPEN_RESULT`, `appMenu`/`MenuSpec`, `queueNotification`, `useCloseGuard`, `providerSaveMode`, `readImageDataUrl`/`dataUrlOrNull`, `sameAddress`, `migrate` dùng đồng nhất giữa các task.
- Rủi ro lớn nhất: B7 và A3/A5 phụ thuộc thứ tự hợp nhất với đợt 2; nếu đợt 2 đổi `StoryDialog` mạnh, đọc lại số dòng trước khi sửa (các dòng trong kế hoạch là của HEAD `d902bd7`).
