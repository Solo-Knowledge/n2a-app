### Task 5: Dọn phần chỉ phục vụ CLI trong lõi và app

**Files:**
- Modify: `src/core/library/errors.ts` (bỏ `EXIT_CODES`; giữ các lớp lỗi và `errorCode`)
- Modify: `src/core/library/config.ts` (bỏ `resolveLibraryPath`), `src/core/library/index.ts:1`, `src/core/library/open.test.ts:5,44,47` (bỏ test của `resolveLibraryPath`)
- Modify: `src/core/library/library.ts:47`, `src/core/library/worker.ts:49,113` (`processName?: "app" | "other"`, mặc định `"app"`)
- Modify: `src/core/library/multiprocess-child.ts:7`, `src/main/controller.test.ts:166` (`"cli"` → `"other"`)
- Modify: `src/renderer/src/view.ts:156-158`, `src/renderer/src/view.test.ts:108-109`
- Modify: chú thích nhắc CLI trong `src/main/controller.ts`, `src/main/worker-exit.ts`, `src/main/worker-process.ts`, `src/core/library/library.ts:1605` và các chỗ `rg` tìm thấy

**Interfaces:**
- Produces: `processName?: "app" | "other"` ở `LibraryOptions` và `RunOptions`; `queueView` coi mọi `runner.name !== "app"` là tiến trình khác.

- [ ] **Step 1: Sửa test `view.test.ts` trước**

```ts
expect(queueView({ ...base, runner: { name: "other", since: 0 }, current: null } as any, names, clock))
  .toMatchObject({ tone: "run", title: "Tiến trình khác đang chuyển thể", detail: "từ 14:02", jobId: null });
expect(queueView({ ...base, runner: { name: "other", since: 0 }, current: cur } as any, names, clock))
  .toMatchObject({ tone: "run", title: "Tiến trình khác đang chuyển thể", detail: "từ 14:02 · Kiếm Lai · Chương 43", progress: "đoạn 12/31 · job #7", jobId: 7 });
// library.db from before phase 4: a lock row still named "cli"
expect(queueView({ ...base, runner: { name: "cli", since: 0 }, current: null } as any, names, clock))
  .toMatchObject({ tone: "run", title: "Tiến trình khác đang chuyển thể" });
```

- [ ] **Step 2:** Run `npx vitest run src/renderer/src/view.test.ts` → FAIL (tiêu đề cũ "CLI đang chuyển thể").
- [ ] **Step 3:** Sửa `view.ts` (`if (q.runner && q.runner.name !== "app")`, tiêu đề mới), rồi các file lõi/app còn lại theo danh sách Files. Kiểu của `runner.name` trong `QueueStatus` (nếu là union có `"cli"`) đổi thành `string`.
- [ ] **Step 4:** Run `rg -n 'n2a (library|story|chapter|run|status|cache|settings|convert|voices|job|queue)|"cli"|\bCLI\b' src` → chỉ còn chuỗi `"cli"` trong test Review Focus 3.
- [ ] **Step 5:** Run `N2A_OUT_DIR=$(mktemp -d) npm run check` → PASS.
- [ ] **Step 6:** Commit `refactor: bỏ mã thoát, --library và tên tiến trình cli khỏi lõi; hàng chờ báo "Tiến trình khác đang chuyển thể"`.

