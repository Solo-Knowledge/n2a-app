### Task 5: Kiểm phần cuối mục lục

**Files:**
- Modify: `src/core/library/source-sync.ts`, `src/core/library/library.ts`, `src/core/library/source-check.ts`, `src/core/library/downloads.ts`
- Test: `src/core/library/source-sync.test.ts`, `src/core/library/source-check.test.ts`

**Interfaces:**
- Consumes: bộ lập lịch, `TocCache` (Task 4), `TocReader` (Task 2).
- Produces:
  - `TAIL_MAX_PAGES = 5` và `planTailApply(known: KnownChapter[], entries: TocEntry[], removed: Set<string>): { add: { url: string; title: string }[]; order: (number | { url: string })[] }` trong `source-sync.ts`. Mỗi chương mới đứng ngay sau mục đã biết gần nhất trước nó trong `entries`; nếu không có thì ngay trước mục đã biết đầu tiên. Thứ tự các chương cũ không đổi.
  - `Library.applyTail(storyId: number, entries: TocEntry[]): { added: number; skippedAudio: number }`, một giao dịch: thêm chương như `applyToc` (`is_new`, `auto_audio`, trần 50), đặt `checked_at`, `check_error = NULL`, `check_wanted = 0`.
  - `checkTail(...)`: `AsyncGenerator<void, void>` cùng tham số với `checkStory`; phát cùng loại sự kiện, `check-done` với `retitled`, `gone`, `back` bằng 0.

- [ ] **Step 1: Viết test hỏng** cho `planTailApply`: thêm ở cuối; thêm giữa hai chương đã biết; bỏ qua bia mộ; chương người dùng đã chuyển chỗ không bị dời; mục trùng tên chương cũ nhưng tên đã đổi thì không đổi tên.
- [ ] **Step 2: Viết test hỏng** cho `checkTail` (mục lục giả 4 mục mỗi trang):
  - `nothing new: page 1 and the last page only, plus one locked chapter`: 5 trang → `order` là `["toc:1", "toc:5", "ch:<khoá đầu tiên>"]`; `check_wanted = 0`, `checked_at` được đặt.
  - `new chapters over three pages: walks back to the first page with a known chapter`: đúng thứ tự, tải nội dung, `added` đúng.
  - `no known chapter in 5 pages: turns into a full check without reading those pages again`.
  - `a one-page toc is applied as a full check`, có đánh dấu `gone`.
  - `never marks gone, renames or reorders`.
  - `a duplicate url in the tail falls back to a full check`.
  - `the first locked chapter opened: goes on with the wall until 5 locked in a row`.
  - `auto_audio queues at most 50 chapters`.
  - `a limit on the last page keeps check_wanted = 2 and stops the source`.
- [ ] **Step 3:** `npx vitest run src/core/library/source-sync.test.ts src/core/library/source-check.test.ts`. Expected: FAIL.
- [ ] **Step 4: Cài đặt.** Đọc trang 1, trang cuối, rồi lùi; dừng ở trang đầu tiên có chương đã biết với `gone_at` null. Chuyển sang toàn bộ: đặt `check_wanted = 1`, cho các trang đã đọc vào `tocCache`. Phần sau khi áp dụng (tải chương mới, tường khoá, tóm tắt) dùng chung với `checkStory`, tham số `wallProbe: 1 | 5` là số chương còn khoá liên tiếp thì dừng trước khi mở được chương nào.
- [ ] **Step 5:** `npx vitest run src/core && npm run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(library): tự kiểm chỉ đọc phần cuối mục lục`.

