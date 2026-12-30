### Task 2: Cửa sổ ẩn giải chữ

**Files:**
- Create: `src/main/page-renderer.ts` (logic, không import Electron), `src/main/page-window.ts` (phần Electron), `src/main/page-renderer.test.ts`
- Modify: `src/main/index.ts` (tạo, truyền vào `Controller`, đóng khi thoát)

**Interfaces:**
- Consumes: `RenderRequest`, `RenderPage`, `PageRenderFailed` (Task 1).
- Produces (`page-renderer.ts`):

```ts
/** What the window gets for a request while `job` is open. Only the page itself (main document) and its listed scripts exist. */
export function answerFor(job: RenderRequest | null, url: string): { status: 200; type: string; body: string } | { status: 404 };

export interface PageWindow {
  /** Loads the page of `job`; every request is answered by `answerFor(job, …)`. */
  load(job: RenderRequest): Promise<void>;
  /** innerHTML when `selector` exists without `pendingAttr`, else null. */
  read(selector: string, pendingAttr: string): Promise<string | null>;
  destroy(): void;
  onGone(cb: () => void): void;
}
export function makePageRenderer(o: { open: () => PageWindow; timeoutMs?: number; idleMs?: number; pollMs?: number }): { render: RenderPage; close(): void };
```

- Mặc định: `timeoutMs` 10 000, `idleMs` 60 000, `pollMs` 50.
- Produces (`page-window.ts`): `export function openPageWindow(): PageWindow`.

- [ ] **Step 1: Viết test hỏng** với `PageWindow` giả và fake timers

```ts
test("answerFor serves only the page and its listed scripts")
// page url -> 200 "text/html; charset=utf-8"; script url -> 200 "text/javascript; charset=utf-8"
// https://cdn.jsdelivr.net/npm/disable-devtool, another path of the same site, and any url with job null -> 404
test("render returns the element once pendingAttr is gone")      // read gives null, null, "<p>a</p>" -> "<p>a</p>"
test("render rejects with PageRenderFailed after 10 s and destroys the window; the next render opens a new one")
test("two renders at once run one after the other, each with its own page")  // second load starts after the first settled
test("abort while loading rejects with AbortError at once and destroys the window")
test("a queued render that is aborted never loads")
test("a window that dies rejects with PageRenderFailed, not a hang")
test("the window is reused, and destroyed 60 s after the last render")
test("close destroys the window, rejects the render in hand and the queued ones, and later renders reject")
```

- [ ] **Step 2:** Chạy `npx vitest run src/main/page-renderer.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Viết `page-renderer.ts`. Giới hạn 10 giây tính cả `load` và chờ giải. Chạy lại test. Expected: PASS.
- [ ] **Step 4:** Viết `page-window.ts`:
  - `BrowserWindow({ show: false, webPreferences: { session, sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false, backgroundThrottling: false } })`, không preload, tắt tiếng.
  - Phiên `session.fromPartition("n2a-page")` (trong bộ nhớ). `protocol.handle` cho cả `http` và `https` trả theo `answerFor`, đăng ký một lần cho phiên. `setPermissionRequestHandler` và `setPermissionCheckHandler` luôn từ chối; `will-download` bị huỷ. WebSocket không đi qua `protocol.handle`, nên thêm `webRequest.onBeforeRequest` huỷ `ws://*/*` và `wss://*/*`. WebRTC: `setWebRTCIPHandlingPolicy("disable_non_proxied_udp")`.
  - Huỷ mọi `will-navigate`, `will-redirect` do trang gây ra; `setWindowOpenHandler` từ chối.
  - `read` dùng `executeJavaScriptInIsolatedWorld`, `selector` và `pendingAttr` đưa vào bằng `JSON.stringify`; kết quả không phải chuỗi thì là `null`.
  - `onGone` gắn với `render-process-gone` và `closed`.
- [ ] **Step 5:** Trong `index.ts`: `const pages = makePageRenderer({ open: openPageWindow })`, truyền `render: pages.render` vào `Controller`, gọi `pages.close()` ở đầu `stopOnce`. Cửa sổ chỉ mở khi có lượt `render` đầu tiên.
- [ ] **Step 6:** Chạy `npm run typecheck && npx vitest run src/main src/boundaries && npm run build:app`. Expected: PASS. (Phần Electron chạy thật ở Task 5.)
- [ ] **Step 7:** Commit `feat(app): cửa sổ ẩn giải chữ, không ra mạng`.

---

