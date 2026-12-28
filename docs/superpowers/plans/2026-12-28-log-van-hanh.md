# Log vận hành cục bộ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Khi app crash hoặc lỗi lúc thao tác, `n2a.log` cho biết chuyện gì vừa xảy ra, ở màn hình nào, kèm stack trace.

**Architecture:** Bản nháp trên nhánh `feat/log-van-hanh` đã có `OpLog` (`src/main/oplog.ts`), log lệnh, log công việc và nút mở thư mục log; giữ nguyên. Kế hoạch thêm ba phần: đánh dấu mở/thoát trong `OpLog`, bộ nhận báo cáo từ giao diện ở tiến trình chính (`UiLog`), và phần bắt lỗi trong renderer. Chỉ tiến trình chính ghi file.

**Tech Stack:** TypeScript, Electron 45, React 19, Vitest, Playwright (e2e flows). Không thêm dependency.

**Spec:** [docs/superpowers/specs/2026-12-28-log-van-hanh-design.md](../specs/2026-12-28-log-van-hanh-design.md). Đọc trước.

## Đã thử trên Electron thật (2026-12-28, bản nháp, Linux)

- Lỗi khi vẽ làm `#root` rỗng (0 phần tử con): cửa sổ trống trơn.
- E2e gây được lỗi vẽ mà app không cần lối vào nào: bọc handler `n2a:invoke` từ `app.evaluate` để `listAssets` trả `42` (mã ở Task 3).
- `location.reload()` không bị `guardNavigation` chặn.
- Thoát bình thường: dòng cuối là `app-quit`. `SIGKILL`: không có, và mở lại cùng `--user-data-dir` vẫn được.

## Global Constraints

- File: `<thư mục cấu hình>/logs/n2a.log`, 2 MB × 5 file, mỗi trường tối đa 4000 ký tự.
- Không ghi API key, tham số lệnh, nội dung chương. Được ghi tên truyện, slug, id, đường dẫn, thông báo lỗi.
- Ghi log không bao giờ ném lỗi ra ngoài và không tạo vòng lặp (lỗi khi báo lỗi thì bỏ qua).
- `logScreen` và `logUiError` không sinh dòng `command`, không phát `changed`.
- Tối đa 20 dòng `ui-error` mỗi phút.
- Không đổi: phản ứng với lỗi nghiêm trọng ở tiến trình chính/nền, quy tắc dừng hàng chờ sau 3 lần lỗi, `library.db`, CSP.
- Không để lại lối vào gây lỗi trong bản đóng gói.
- Chữ cho người dùng bằng tiếng Việt, không emoji. Comment trong code bằng tiếng Anh như code hiện có.

## Review Focus

1. **Máy mất điện khi đang ghi, dòng cuối bị cụt.** Mong đợi: lần mở sau báo `previous-run-unclean`, và dòng mới bắt đầu ở dòng riêng. Test ở Task 1.
2. **Có dòng đến sau `app-quit`** (worker thoát muộn). Mong đợi: bị bỏ, lần mở sau không báo nhầm. Test ở Task 1.
3. **Lỗi lặp liên tục rồi ngừng hẳn.** Mong đợi: số dòng bị bỏ vẫn được ghi, không phải đợi lỗi kế tiếp. Test ở Task 2.
4. **`throw "chuỗi"`, `Promise.reject(undefined)`, hoặc `error` không có đối tượng lỗi.** Mong đợi: vẫn có dòng `ui-error` với thông báo đọc được. Test ở Task 3.
5. **Cảnh báo vô hại "ResizeObserver loop…" của Chromium** đến qua `window` `error`. Mong đợi: không ghi. Test ở Task 3.

## File

| File | Trách nhiệm |
|---|---|
| `src/main/oplog.ts` (sửa) | Thêm `start`, `quit` |
| `src/main/ui-log.ts` (mới) | Kiểm tra và ghi báo cáo từ giao diện, giới hạn số dòng |
| `src/renderer/src/report.ts` (mới) | Dựng báo cáo từ lỗi/màn hình, gắn listener vào `window` |
| `src/renderer/src/ErrorBoundary.tsx` (mới) | Bắt lỗi khi vẽ, màn "Giao diện gặp lỗi" |
| `scripts/e2e/flows/log.mjs` (mới) | E2e của log |

---

### Task 1: Biết lần chạy trước có thoát bình thường không

**Files:**
- Modify: `src/main/oplog.ts`, `src/main/index.ts`, `scripts/e2e/lib/harness.mjs`, `scripts/e2e/flows/run-all.mjs`
- Create: `scripts/e2e/flows/log.mjs`
- Test: `src/main/oplog.test.ts`

**Interfaces:**
- Produces:
  - `OpLog.start(fields: LogFields): void`: ghi `previous-run-unclean` nếu cần, rồi `app-start`.
  - `OpLog.quit(): void`: ghi `app-quit`; mọi `write` sau đó bị bỏ.
  - Harness: `h.relaunch(): Promise<Page>` mở lại app trên cùng config, thư viện và user data; cập nhật `h.app`, `h.page`. `h.close()` đóng app hiện tại.

- [ ] **Step 1: Viết test hỏng** trong `oplog.test.ts` (dùng `dir`, `text()` có sẵn)

```ts
const events = () => text().trimEnd().split("\n").map((l) => l.split(" ").slice(1, 3).join(" "));
const open = () => new OpLog(join(dir, "logs"), { now: () => new Date("2026-12-28T01:02:03.004Z") });

test("the first run and a run after a clean quit report nothing", () => {
  const a = open(); a.start({}); a.quit();
  open().start({});
  expect(events()).toEqual(["INFO app-start", "INFO app-quit", "INFO app-start"]);
});

test("a run that did not quit is reported by the next one, with its last time and event", () => {
  const a = open(); a.start({}); a.write("info", "command", { name: "x" });
  open().start({});
  expect(events()).toEqual(["INFO app-start", "INFO command", "WARN previous-run-unclean", "INFO app-start"]);
  expect(text()).toContain('previous-run-unclean {"lastTime":"2026-12-28T01:02:03.004Z","lastEvent":"command"}');
});

test("a last line cut by a power loss is reported and does not swallow the next line", () => {
  mkdirSync(join(dir, "logs"));
  writeFileSync(join(dir, "logs", "n2a.log"), "2026-12-28T01:00:00.000Z INFO app-quit {}\n2026-12-2");
  open().start({ version: "1" });
  const lines = text().trimEnd().split("\n");
  expect(lines[1]).toBe("2026-12-2");
  expect(lines[2]).toMatch(/ WARN previous-run-unclean \{\}$/);
  expect(lines[3]).toMatch(/ INFO app-start /);
});

test("nothing is written after quit", () => {
  const a = open(); a.start({}); a.quit(); a.write("info", "late");
  expect(events().at(-1)).toBe("INFO app-quit");
});
```

Thêm vào test "a folder that cannot be written never throws": `start({})` và `quit()` cũng không ném.

Sửa test "queue events": `video-started` giờ cho `["info", "queue.video-started", { jobId: 1, story: "Tên" }]`; đổi tên test thành `queue events: ids, results and the story of a video, never a chapter title or a file name`.

- [ ] **Step 2: Chạy, phải hỏng**

Run: `npx vitest run src/main/oplog.test.ts`
Expected: FAIL, `a.start is not a function`, và `video-started` thiếu `story`.

- [ ] **Step 3: Làm `start` và `quit` trong `oplog.ts`**

Dòng cuối = dòng không rỗng cuối cùng của `n2a.log`. Không có file hoặc file rỗng: lần đầu, không báo. Dòng khớp `<ISO> <MỨC> app-quit `: thoát bình thường. Còn lại là không bình thường; chỉ kèm `lastTime`, `lastEvent` khi dòng đọc được đúng dạng. File không kết thúc bằng `\n` thì chèn `\n` trước khi ghi. `video-started` thêm `story`; sửa comment của `eventLogEntry` và đầu file cho khớp.

- [ ] **Step 4: Nối vào `index.ts`**

`log.write("info", "app-start", {...})` thành `log.start({...})`; `will-quit` gọi `log.quit()`. Vẫn nằm trong `if (gotLock)`.

- [ ] **Step 5: Chạy, phải qua**

Run: `npx vitest run src/main/oplog.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 6: E2e `flows/log.mjs`** (thêm `h.relaunch` vào harness, thêm `"log"` vào `flows` của `run-all.mjs`)

Đọc `<h.cfg>/logs/n2a.log` và kiểm theo thứ tự:
1. `await h.app.close()`: dòng cuối là `app-quit`.
2. `await h.relaunch()`: chưa có `previous-run-unclean`.
3. `h.app.process().kill("SIGKILL")`, chờ sự kiện `exit` của tiến trình, `await h.relaunch()`: có đúng một `previous-run-unclean`.

Run: `npm run build:app && npm run build:e2e-tools && xvfb-run -a node scripts/e2e/flows/log.mjs`
Expected: `d9-log OK`.

- [ ] **Step 7: Commit** `feat(log): nhận ra lần chạy trước không thoát bình thường`

---

### Task 2: Tiến trình chính nhận báo cáo từ giao diện

**Files:**
- Create: `src/main/ui-log.ts`
- Modify: `src/main/controller.ts`, `src/main/api.ts`
- Test: `src/main/ui-log.test.ts`, `src/main/controller.test.ts`

**Interfaces:**
- Consumes: `LogLevel`, `LogFields` từ `./oplog`.
- Produces:
  - `UI_SCREENS = ["setup", "library", "discover", "story", "jobs", "assets", "settings"] as const`
  - `class UiLog { constructor(write: (level: LogLevel, event: string, fields: LogFields) => void); screen(v: unknown): void; error(v: unknown): void; flush(): void }`
  - `Controller.uiLog: UiLog`
  - Lệnh API `logScreen(v: unknown)`, `logUiError(v: unknown)`; dạng đầu vào:

```ts
type ScreenReport = { name: (typeof UI_SCREENS)[number]; slug?: string; job?: number };
type UiErrorReport = { kind: "error" | "rejection" | "render"; error?: string; message: string; stack?: string; componentStack?: string };
```

- [ ] **Step 1: Viết test hỏng** `ui-log.test.ts` (`out` gom các lần gọi `write`; dùng `vi.useFakeTimers()`)

```ts
test("a screen is logged with its known fields only", () => {
  ui.screen({ name: "story", slug: "kiem-lai", text: "x" });
  expect(out).toEqual([["info", "screen", { name: "story", slug: "kiem-lai" }]]);
});
test("an error carries the screen it happened on", () => {
  ui.screen({ name: "jobs", job: 3 });
  ui.error({ kind: "render", error: "TypeError", message: "m", stack: "s", componentStack: "c", extra: 1 });
  expect(out[1]).toEqual(["error", "ui-error", { screen: "jobs", job: 3, kind: "render", error: "TypeError", message: "m", stack: "s", componentStack: "c" }]);
});
test("an error before any screen is logged too", () => {
  ui.error({ kind: "error", message: "m" });
  expect(out).toEqual([["error", "ui-error", { kind: "error", message: "m" }]]);
});
test("malformed reports are refused and write nothing", () => {
  for (const v of [null, 1, {}, { name: "khac" }, { name: "story", slug: 5 }, { name: "jobs", job: "1" }]) expect(() => ui.screen(v)).toThrow(InputError);
  for (const v of [null, {}, { kind: "khac", message: "m" }, { kind: "error" }, { kind: "error", message: "m", stack: 1 }]) expect(() => ui.error(v)).toThrow(InputError);
  expect(out).toEqual([]);
});
test("20 errors a minute; the rest are counted once the minute ends, even if no error follows", () => {
  for (let i = 0; i < 50; i++) ui.error({ kind: "error", message: `${i}` });
  expect(out).toHaveLength(20);
  vi.advanceTimersByTime(60_000);
  expect(out[20]).toEqual(["warn", "ui-error-suppressed", { count: 30 }]);
  ui.error({ kind: "error", message: "again" });
  expect(out).toHaveLength(22);
});
test("flush writes the pending count at once, and only once", () => {
  for (let i = 0; i < 21; i++) ui.error({ kind: "error", message: "m" });
  ui.flush();
  ui.flush();
  vi.advanceTimersByTime(60_000);
  expect(out.filter((l) => l[1] === "ui-error-suppressed")).toEqual([["warn", "ui-error-suppressed", { count: 1 }]]);
});
```

Trong `controller.test.ts` (dùng `call`, `logText`, `events` có sẵn):

```ts
test("log: screen and UI errors are recorded without a command line or a refresh, even with no library", async () => {
  events.length = 0;
  await call("logScreen", { name: "setup" });
  await call("logUiError", { kind: "error", message: "hỏng", stack: "at x.js:1" });
  expect(logText()).toContain('INFO screen {"name":"setup"}');
  expect(logText()).toMatch(/ERROR ui-error \{"screen":"setup",.*"stack":"at x\.js:1"/);
  expect(logText()).not.toContain('"logScreen"');
  expect(events).toEqual([]);
});
```

- [ ] **Step 2: Chạy, phải hỏng**

Run: `npx vitest run src/main/ui-log.test.ts src/main/controller.test.ts`
Expected: FAIL, không có `./ui-log`; `Lệnh không hợp lệ: logScreen`.

- [ ] **Step 3: Làm `ui-log.ts`**

Cửa sổ 60 giây bắt đầu từ `ui-error` đầu tiên của cửa sổ. Bộ hẹn giờ phải `unref()`. Chuỗi dài hơn 20.000 ký tự thì cắt trước khi đưa cho `write` (che key và cắt 4000 vẫn do `OpLog` làm).

- [ ] **Step 4: Nối vào controller và api**

`uiLog` ghi qua `this.log`. Hai lệnh gọi thẳng `c.uiLog.screen(v)` và `c.uiLog.error(v)`, có trong `READS`, không có trong `LOGGED_READS`. `Controller.shutdown()` gọi `uiLog.flush()`.

- [ ] **Step 5: Chạy, phải qua**

Run: `npx vitest run src/main/ui-log.test.ts src/main/controller.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 6: Commit** `feat(log): nhận màn hình và lỗi giao diện ở tiến trình chính`

---

### Task 3: Bắt lỗi trong giao diện và màn "Giao diện gặp lỗi"

**Files:**
- Create: `src/renderer/src/report.ts`, `src/renderer/src/ErrorBoundary.tsx`
- Modify: `src/renderer/src/main.tsx`, `src/renderer/src/App.tsx`, `scripts/e2e/flows/log.mjs`, `AGENTS.md`, `README.md`, `docs/ROADMAP.md`, spec (dòng trạng thái)
- Test: `src/renderer/src/report.test.ts`

**Interfaces:**
- Consumes: lệnh `logScreen`, `logUiError` và hai kiểu ở Task 2; `api.openLogFolder()` có sẵn; `h.relaunch` ở Task 1.
- Produces:
  - `errorReport(kind: UiErrorReport["kind"], e: unknown, componentStack?: string | null): UiErrorReport`
  - `isNoise(message: string): boolean`
  - `reportError(kind, e, componentStack?): void` và `reportScreen(r: ScreenReport): void`: gọi lệnh, nuốt mọi lỗi.
  - `installErrorReporting(): void`: listener `error` và `unhandledrejection` của `window`.
  - `class ErrorBoundary extends Component<{ children: ReactNode }>`

- [ ] **Step 1: Viết test hỏng** `report.test.ts`

```ts
test("an Error keeps its name, message and stack", () => {
  const e = new TypeError("hỏng");
  expect(errorReport("render", e, "\n at App")).toEqual({ kind: "render", error: "TypeError", message: "hỏng", stack: e.stack, componentStack: "\n at App" });
});
test("anything can be thrown: the message is always readable text", () => {
  expect(errorReport("error", "chuỗi")).toEqual({ kind: "error", message: "chuỗi" });
  expect(errorReport("rejection", undefined)).toEqual({ kind: "rejection", message: "undefined" });
  expect(errorReport("error", { a: 1 })).toEqual({ kind: "error", message: '{"a":1}' });
  const loop: any = {}; loop.self = loop;
  expect(errorReport("error", loop).message).toBe("[object Object]");
  expect(errorReport("error", new Error("")).message).toBe("(không có thông báo)");
});
test("the ResizeObserver notice is noise, a real error is not", () => {
  expect(isNoise("ResizeObserver loop completed with undelivered notifications.")).toBe(true);
  expect(isNoise("ResizeObserver loop limit exceeded")).toBe(true);
  expect(isNoise("ResizeObserver is not defined")).toBe(false);
});
```

- [ ] **Step 2: Chạy, phải hỏng**

Run: `npx vitest run src/renderer/src/report.test.ts`
Expected: FAIL, không có `./report`.

- [ ] **Step 3: Làm `report.ts`**

Sự kiện `error` có `ev.error` rỗng thì báo `ev.message`. Không gọi `preventDefault()`: console vẫn hiện lỗi.

- [ ] **Step 4: Làm `ErrorBoundary.tsx`, nối `main.tsx` và `App.tsx`**

- `componentDidCatch` gọi `reportError("render", e, info.componentStack)`.
- Khi lỗi, vẽ `<main className="setup">` (class có sẵn) với đúng chữ sau:
  - `h1`: `Giao diện gặp lỗi`
  - `p`: `Hàng chờ vẫn chạy ở nền. Lỗi đã được ghi vào log.`
  - nút chính `Tải lại`: `window.location.reload()`
  - nút `Mở thư mục log`: `api.openLogFolder()`; hỏng thì hiện `errorText(e)` ngay dưới nút.
- Màn này không dùng `useUi`: `UiProvider` nằm bên trong boundary nên đã bị gỡ.
- `main.tsx`: gọi `installErrorReporting()` trước `createRoot`, bọc `<App />` bằng `<ErrorBoundary>`.
- `App.tsx`, trong `Shell`: một `useEffect` gọi `reportScreen`. Chưa có `state` thì không gọi; `state.kind !== "ready"` thì `{ name: "setup" }`; còn lại lấy từ `screen` (`slug` khi là `story`, `job` khi là `jobs` và khác `null`). Phụ thuộc là các giá trị nguyên thuỷ (`state?.kind`, tên, slug, job), không phải đối tượng `screen`.

- [ ] **Step 5: Chạy, phải qua**

Run: `npx vitest run src/renderer/src && npm run typecheck`
Expected: PASS (gồm `style-guard.test.ts`).

- [ ] **Step 6: Mở rộng `flows/log.mjs`** (chạy trước phần của Task 1)

Gây lỗi vẽ từ e2e:

```js
await h.app.evaluate(({ ipcMain }) => {
  const real = ipcMain._invokeHandlers.get("n2a:invoke");
  ipcMain.removeHandler("n2a:invoke");
  ipcMain.handle("n2a:invoke", (e, name, args) => (name === "listAssets" && !globalThis.__healed ? { ok: true, value: 42 } : real(e, name, args)));
});
```

Kiểm theo thứ tự:
1. Log có `INFO screen {"name":"library"}`.
2. `h.page.evaluate(() => setTimeout(() => { throw new Error("loi-thu-nghiem"); }))`: có `ERROR ui-error` với `"screen":"library"`, `"kind":"error"`, `loi-thu-nghiem`, `"stack"`.
3. `h.page.evaluate(() => void Promise.reject(new Error("reject-thu-nghiem")))`: có `"kind":"rejection"`.
4. Gây lỗi vẽ rồi mở "Tài nguyên": hiện heading `Giao diện gặp lỗi`; log có `"screen":"assets","kind":"render"` và `"componentStack"`.
5. Thay `shell.openPath` bằng hàm ghi lại đường dẫn và trả `""`, bấm `Mở thư mục log`: đường dẫn là `<h.cfg>/logs`.
6. Đặt `globalThis.__healed = true` ở tiến trình chính, bấm `Tải lại`: thanh "Điều hướng" hiện lại, mở "Tài nguyên" được.

Run: `npm run build:app && xvfb-run -a node scripts/e2e/flows/log.mjs`
Expected: `d9-log OK`.

- [ ] **Step 7: Cập nhật tài liệu**

- `AGENTS.md`, mục "Operation log": thêm `ui-log.ts`, `report.ts`, `ErrorBoundary.tsx`, `start`/`quit`, luật 20 dòng/phút; sửa câu cấm ghi tên truyện thành cho phép tên truyện và slug, vẫn cấm key, tham số lệnh, nội dung chương; dẫn tới spec.
- `README.md`: thêm vào gạch đầu dòng "Log vận hành" rằng khi giao diện lỗi, app hiện nút "Tải lại" và "Mở thư mục log".
- Spec: dòng trạng thái thành `Trạng thái: đã làm`; `ROADMAP.md`: bỏ `(chưa làm xong)`, thêm mục chưa đánh dấu `- [ ] Log vận hành: mở thư mục log từ menu và từ Cài đặt trên Windows thật` vào danh sách việc của giai đoạn đang mở.

- [ ] **Step 8: Kiểm tra toàn bộ**

Run: `npm run check`, rồi `xvfb-run -a npm run test:e2e:app` và `xvfb-run -a npm run test:e2e:flows` (hai lệnh sau chạy song song được, sau khi `check` xong)
Expected: tất cả qua, gồm `d9-log OK` và `worker-fail e2e OK`.

- [ ] **Step 9: Commit** `feat(log): ghi lỗi giao diện và hiện màn báo lỗi thay cửa sổ trống`

## Làm tay sau cùng (cần Windows thật)

Cài bản build, mở thư mục log từ **Trợ giúp** và từ **Cài đặt > Hỗ trợ**, rồi kết thúc app bằng Task Manager và mở lại: log có `previous-run-unclean`.
