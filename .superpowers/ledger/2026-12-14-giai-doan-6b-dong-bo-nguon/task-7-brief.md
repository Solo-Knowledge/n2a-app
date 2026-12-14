### Task 7: `runDownloads` ba loại việc và các lệnh của truyện

**Files:**
- Modify: `src/core/library/downloads.ts`, `src/core/library/library.ts`
- Test: `src/core/library/downloads.test.ts`, `src/core/library/sourced.test.ts`

**Interfaces:**
- Consumes: `checkStory`, `syncStory` (Task 5–6).
- Produces:

```ts
// library.ts
sourceWork(): { storyId: number; slug: string; source: string; sourceUrl: string; tocDone: boolean; kind: "download" | "check" | "sync" }[]; // sắp theo kind (download, check, sync) rồi created_at, id
requestCheck(slug: string): void;                         // InputError nếu không có source hoặc toc_done = 0
flagDueChecks(now: number, enabled: (sourceId: string) => boolean): number; // spec 4.2, trả số truyện được đặt cờ
stopSourceWork(slug: string): void;                       // check_wanted = 0, mọi sync_wanted = 0
setSourceOptions(slug: string, p: { autoCheck?: boolean; autoAudio?: boolean }): void;
markNewSeen(slug: string): void;                          // is_new = 0 cho cả truyện
retryLocked(chapterId: number): void;                     // bi-khoa → chua-tai, force_open = 1
restoreRemoved(slug: string): number;                     // xoá bia mộ, requestCheck, trả số bia mộ đã xoá
```

- Mọi lệnh dành cho truyện có nguồn mà gọi trên truyện thường thì ném `InputError("Truyện này không lấy từ nguồn.")`.
- `runDownloads`:
  - lấy việc từ `sourceWork()` thay cho `downloadWork()`; `downloadWork` có thể xoá nếu không còn ai dùng;
  - tập `skipped` tính theo khoá `${storyId}:${kind}`;
  - **chọn lại việc sau mỗi lượt truyện** (spec 7);
  - `kind` dẫn tới `downloadStory` / `checkStory` / `syncStory`.

- [ ] **Step 1: Viết test hỏng:**
  - `"download work comes before checks and checks before syncs, across stories"`: dùng thứ tự sự kiện.
  - `"a story downloaded in this run is checked in the same run when check_wanted"`.
  - `"a disabled source keeps check_wanted and sync_wanted and is not called; enabling runs them"` (Review Focus 4).
  - `"flagDueChecks: auto_check, 12 hours, toc_done, enabled source"`: dùng `now` giả; 4 truyện, chỉ truyện quá hạn được đặt cờ.
  - `"stopSourceWork clears the flags"`.
  - `"retryLocked: the chapter is opened even after the locked streak"`.
  - `"restoreRemoved: the deleted chapter comes back at its source place after the check"`.
  - `"commands for a source story refuse a hand-made story"`.

- [ ] **Step 2: Chạy** `npx vitest run src/core/library/downloads.test.ts src/core/library/sourced.test.ts`. Mong đợi: FAIL.

- [ ] **Step 3: Viết** các method và sửa vòng `runDownloads`.

- [ ] **Step 4: Chạy** `npx vitest run src/core`. Mong đợi: PASS.

- [ ] **Step 5: Commit** `feat(library): hàng việc với nguồn gồm tải, kiểm và đồng bộ`.

---

