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

