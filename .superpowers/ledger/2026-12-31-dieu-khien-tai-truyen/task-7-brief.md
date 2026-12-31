### Task 7: Lệnh, tiến độ, tự kiểm theo ngày và log

**Files:**
- Modify: `src/main/controller.ts`, `src/main/api.ts`, `src/main/index.ts` (`showWindow`), `src/main/oplog.ts`, `src/shared/ipc.ts`, `src/core/library/library.ts` (bỏ `stopSourceWork`)
- Test: `src/main/controller.test.ts`, `src/main/oplog.test.ts`

**Interfaces:**
- Consumes: Task 3, 4, 5.
- Produces, lệnh cho renderer:
  - `pauseStory(slug)`: thay `stopSourceWork`. Gọi `lib.pauseStory`, xoá `tocCache` của truyện, luôn `stopDownloads({ io: false })` rồi `wakeDownloads()`.
  - `resumeFetch(slug)`
  - `downloadChapters(slug, ids: number[])` → `{ queued: number; skipped: number }`
  - `sourceStops()` → `{ source: string; name: string; kind: StopKind; message: string; retryAt: number | null; waitingChecks: number }[]`
  - `resumeSource(sourceId)` → `clearSourceStop` rồi `wakeDownloads()`
- Produces: `DownloadStatus` thêm `wait?: { attempt: 1 | 2; until: number; status: number | null }`, bị xoá ở sự kiện kế tiếp của truyện đó.
- Produces: `Controller.dailyChecks(): void`, gọi khi thư viện sẵn sàng (`start`, `retryOpen`, `chooseLibrary`) và trong `showWindow()`. Không gọi trong `tick()`. Bỏ `scanDueChecks`, `DUE_SCAN_MS`.
- `Controller` giữ một `TocCache` cho mỗi thư viện đang mở.

- [ ] **Step 1: Viết test hỏng** trong `controller.test.ts`:
  - `pauseStory cuts the running request, survives reopening the library, and resumeFetch goes on`.
  - `pauseStory on one story lets the others go on`.
  - `closing the app while a request waits: reopening goes on by itself` (Review Focus 2).
  - `a stopped source stays stopped after reopening until resumeSource`; `sourceStops` có tên nguồn và `waitingChecks`.
  - `downloadChapters checks its arguments`: slug lạ, mảng rỗng, id không phải số nguyên đều là `InputError`.
  - `downloadChapters makes no audio job`.
  - `dailyChecks: once at start, not again the same day, again when the window is shown after midnight` (`vi.setSystemTime`); `tick()` một mình qua nửa đêm không xếp hàng.
  - `downloadsStatus shows the wait and drops it when the request goes on`.
  - `oplog.test.ts`: `source-stop` → `["warn", "downloads.source-stop", { slug, source, kind, status, retryAt, message }]`; `wait` → `["info", "downloads.wait", { slug, attempt, status, until }]`.
- [ ] **Step 2:** `npx vitest run src/main`. Expected: FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces. Sự kiện `source-stop` xoá tiến độ của mọi truyện thuộc nguồn và phát `changed`.
- [ ] **Step 4:** `npx vitest run src/main src/core && npm run typecheck`. Expected: PASS (renderer còn gọi `stopSourceWork` thì đổi sang `pauseStory` ngay ở task này).
- [ ] **Step 5: Commit** `feat(app): lệnh dừng, tiếp tục, tải chương đã chọn và tự kiểm mỗi ngày`.

