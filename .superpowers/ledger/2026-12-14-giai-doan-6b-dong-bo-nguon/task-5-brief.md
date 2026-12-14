### Task 5: `checkStory` — kiểm tra với nguồn

**Files:**
- Modify: `src/core/library/downloads.ts`: tách `drain` thành hàm cấp module dùng chung; thêm sự kiện; `drain` tôn trọng `force_open`.
- Create: `src/core/library/source-check.ts`
- Test: `src/core/library/source-check.test.ts`. Chuyển `fakeSource` của `downloads.test.ts` sang `src/core/library/fake-source.ts` (chỉ dùng trong test) để hai file dùng chung, và cho nó mục lục thay được (`f.entries: TocEntry[]`).

**Interfaces:**
- Consumes: `Library.applyToc` (Task 4).
- Produces:

```ts
// downloads.ts
export async function drainPending(lib: Library, source: Source, story: { storyId: number; slug: string }, ctx: SourceCtx, o: Pick<RunOptions, "signal" | "onEvent">): Promise<"done" | "stopped">;
export type DownloadEvent = /* các loại cũ */ 
  | { type: "check-start"; slug: string }
  | { type: "check-page"; slug: string; page: number; pages: number }
  | { type: "check-done"; slug: string; summary: CheckSummary }
  | { type: "check-error"; slug: string; message: string }
  | { type: "sync-chapter"; slug: string; done: number; total: number }
  | { type: "sync-done"; slug: string; summary: SyncSummary };
// source-check.ts
export type CheckSummary = { added: number; addedLocked: number; unlocked: number; retitled: number; gone: number; back: number; reordered: boolean; queued: number; skippedAudio: number };
export async function checkStory(lib: Library, source: Source, story: { storyId: number; slug: string; sourceUrl: string }, ctx: SourceCtx, o: Pick<RunOptions, "signal" | "onEvent">): Promise<void>;
// library.ts
lockWall(storyId: number): { id: number; sourceUrl: string; position: number }[]; // bi-khoa, không gone, theo position
noteStillLocked(chapterId: number): void; // fetched_at = now
```

- Luồng `checkStory`:
  1. Gom mục lục: `source.toc`, phát `check-page` theo từng trang.
     - Abort: return và giữ `check_wanted`.
     - `SourceRefused`/`SourceLayoutChanged`: ghi `fetch_error`, phát `story-error`.
     - `SourceTransient`/`SourceNotFound`: ghi `check_error`, `checked_at = now`, `check_wanted = 0`, phát `check-error`.
  2. Gọi `applyToc`. Nếu `{ untrusted }` thì ghi `fetch_error` = câu đó và phát `story-error`.
  3. `drainPending` tải chương mới, giữ quy tắc chuỗi khoá có sẵn.
  4. Tường khoá: duyệt `lockWall` và mở từng chương.
     - `ok` qua kiểm nội dung: đặt `is_new = 1`. Đặt `auto_audio = 1` nếu truyện bật và còn ngân sách `AUTO_AUDIO_CAP − số cờ đã đặt ở bước 2`; hết ngân sách thì cộng `skippedAudio`. Rồi gọi `storeFetchedText`. Chuỗi khoá về 0.
     - `locked`: gọi `noteStillLocked`, chuỗi khoá +1.
     - Dừng khi chuỗi khoá đạt `LOCKED_STREAK`.
     - Lỗi tạm thời: ghi `check_error`, dừng.
  5. Phát `check-done`.
     - `addedLocked` = số chương mới vẫn `bi-khoa` sau bước 3.
     - `queued` = số `job_items` được thêm trong lần kiểm. Đếm bằng chênh lệch số dòng của job auto trước và sau, hoặc để `storeFetchedText` trả về; người xây dựng chọn.
- `drainPending`: chương `force_open = 1` luôn được mở, không xét chuỗi khoá và không được tính vào chuỗi. Có kết quả thì đặt `force_open = 0`.

- [ ] **Step 1: Chuyển `fakeSource`** sang `fake-source.ts`. Chạy `npx vitest run src/core/library/downloads.test.ts`. Mong đợi: PASS, không đổi hành vi.

- [ ] **Step 2: Viết test hỏng** trong `source-check.test.ts`. Truyện đã tải xong bằng `runDownloads` rồi mới đổi `f.entries` / `f.chapterFn`:
  - `"new chapters are added and downloaded; summary counts them"`;
  - `"the lock wall moved back by 3: 3 + 5 chapter requests, 3 unlocked with text and is_new"`;
  - `"abort while reading the toc changes nothing and keeps check_wanted"`;
  - `"abort after the toc was applied keeps it applied, check_wanted 0, the new chapters stay chua-tai"` (Review Focus 1);
  - `"an untrusted toc stops the story with fetch_error and changes nothing"`;
  - `"a transient toc error writes check_error and checked_at, clears check_wanted, and leaves fetch_error null"`;
  - `"SourceRefused while opening the lock wall stops the story with fetch_error"`;
  - `"auto_audio on: new and unlocked chapters with text are queued, at most 50 per check"`;
  - `"auto_audio off: no job"`;
  - `"force_open: a chapter after the locked streak is opened and does not extend the streak"`;
  - `"a story deleted during the check writes nothing and does not throw"` (Review Focus 3).

- [ ] **Step 3: Chạy** `npx vitest run src/core/library/source-check.test.ts`. Mong đợi: FAIL.

- [ ] **Step 4: Viết** `drainPending` (tách từ `downloadStory`; `downloadStory` gọi nó), `lockWall`, `noteStillLocked`, `checkStory`.

- [ ] **Step 5: Chạy** `npx vitest run src/core/library`. Mong đợi: PASS, kể cả `downloads.test.ts`.

- [ ] **Step 6: Commit** `feat(library): kiểm tra chương mới và tường khoá`.

---

