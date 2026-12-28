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
