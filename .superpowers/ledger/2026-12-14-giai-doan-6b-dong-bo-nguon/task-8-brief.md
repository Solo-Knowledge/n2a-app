### Task 8: Controller, IPC và thông báo

**Files:**
- Modify: `src/main/controller.ts`, `src/main/api.ts`, `src/preload/index.ts`, `src/renderer/src/api.ts` (kiểu), `src/main/queue-notify.ts`, `src/main/index.ts`
- Test: `src/main/controller.test.ts`, `src/main/queue-notify.test.ts`

**Interfaces:**
- Consumes: các method ở Task 6–7.
- Produces:
  - IPC (thêm vào danh sách lệnh của controller, dòng ~465):
    - `checkSource(slug)`, `previewSync(slug, range?)`, `syncSource(slug, range?)`;
    - `stopSourceWork(slug)`, `setSourceOptions(slug, opts)`, `markNewSeen(slug)`;
    - `resolveConflict(chapterId, choice: "source" | "mine")`, `retryLocked(chapterId)`, `restoreRemoved(slug)`.
  - Lệnh làm phát sinh việc thì gọi `wakeDownloads()`.
  - `resolveConflict(..., "source")` chạy `takeFromSource` qua `tracked()` với ưu tiên `interactive`.
  - `stopSourceWork`: gọi `lib.stopSourceWork`. Nếu `progress` đang có slug này thì `await stopDownloads({ io: false })` rồi `wakeDownloads()`.
  - Lịch tự kiểm: khi thư viện `ready` và trong `tick()` mỗi `DUE_SCAN_MS`, gọi `lib.flagDueChecks(now, enabled)`. Kết quả > 0 thì `wakeDownloads()`.
  - `progress` có thêm `phase: "check" | "sync"` cùng `page/pages` hoặc `done/total`. `DownloadStatus` mang chúng sang màn Job.
  - `queue-notify.ts`: `export function sourceCheckNotification(batch: { name: string; added: number; unlocked: number }[], o: { windowHidden: boolean }): Notice | null`:
    - `null` khi cửa sổ không ẩn, hoặc tổng `added + unlocked` bằng 0;
    - một truyện: `"<tên>: +N chương mới"`; N = `added + unlocked`;
    - nhiều truyện: `"K truyện có chương mới"`.
  - `index.ts` gom các `check-done` trong 60 giây rồi gọi hàm trên.

- [ ] **Step 1: Viết test hỏng:**
  - `controller.test.ts`:
    - `"checkSource sets check_wanted and wakes the downloads"`;
    - `"the due scan flags an overdue story on ready"` (đồng hồ giả, như các test hẹn giờ có sẵn);
    - `"stopSourceWork aborts the running check of that story and the next run does not redo it"`;
    - `"resolveConflict source takes the source text"`;
    - `"IPC validates input: bad slug, bad chapter id, bad range"`.
  - `queue-notify.test.ts`:
    - ba trường hợp: ẩn / không ẩn, không có gì mới, một truyện / nhiều truyện;
    - câu chữ đúng như trên.

- [ ] **Step 2: Chạy** `npx vitest run src/main`. Mong đợi: FAIL.

- [ ] **Step 3: Viết** controller, api, preload, kiểu renderer, thông báo.

- [ ] **Step 4: Chạy** `npm run check`. Mong đợi: xanh (typecheck, toàn bộ vitest kể cả boundaries, build, smoke).

- [ ] **Step 5: Commit** `feat(main): IPC kiểm tra và đồng bộ với nguồn, tự kiểm định kỳ, thông báo chương mới`.

---

