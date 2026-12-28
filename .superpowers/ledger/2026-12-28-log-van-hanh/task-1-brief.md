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

