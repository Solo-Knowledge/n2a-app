### Task 1: Schema 10 và chương chưa có văn bản trong lõi

**Files:**
- Modify: `src/core/library/store.ts` (phần tử thứ hai của `MIGRATIONS`; export `MIGRATIONS` chỉ để test dựng DB v9)
- Modify: `src/core/library/library.ts` (`ChapterStatus`, `chapterStatus`, `storyInfo`, `createJob`, `getStatus`/`showStory` dùng chung `keys`, `updateChapter`)
- Modify: `src/core/library/worker.ts:~253` (chương không có văn bản → mục lỗi với câu "Chương chưa có nội dung.")
- Modify: `src/main/api.ts` (trả `noText`), `src/renderer/src/StoryScreen.tsx` + `src/renderer/src/view.ts` (thông báo "bỏ qua N chương chưa có nội dung")
- Test: `src/core/library/open.test.ts`, `src/core/library/jobs.test.ts`, `src/core/library/library.test.ts`, `src/renderer/src/view.test.ts`

**Interfaces:**
- Produces:
  - Cột `stories.source`, `stories.toc_done`, `stories.fetch_error`, chỉ mục `stories_source`.
  - Cột `chapters.fetch_state`, `chapters.fetch_error`, `chapters.fetched_at` (SQL đúng như spec 4.1).
  - `ChapterStatus` thêm `fetch: "chua-tai" | "bi-khoa" | "loi-tai" | null`, `fetchError: string | null`, `fetchInferred: boolean` (`bi-khoa` và `fetched_at` NULL).
  - `storyInfo`/`showStory` thêm `source: string | null`, `tocDone: boolean`, `fetchError: string | null`, `fetchCounts: { total: number; fetched: number; locked: number; failed: number; pending: number }`.
  - `createJob(...)` trả thêm `noText: number`.
  - Test helper `makeV9Library(root: string, seed?: (db: DatabaseSync) => void)` trong `src/core/library/test-helpers.ts` (dùng `MIGRATIONS[0]`, `user_version = 9`, WAL tuỳ chọn).

- [ ] **Step 1: Viết test hỏng**
  - `open.test.ts` `a phase-5 library is upgraded to 10 with its data intact` — `test.each(["delete", "wal"])`: `makeV9Library` với một truyện, một chương có `audio_file`, một job. `openLibrary` → `user_version === 10`; truyện, chương, job còn nguyên; `source === null`, `toc_done === 0`, `fetch_state === null`.
  - `open.test.ts` `a new library runs both steps`: `user_version === 10 === SCHEMA_VERSION`.
  - `jobs.test.ts` `range and missing jobs skip chapters without text and count them`: dựng 5 chương, đặt chương 2 và 4 `fetch_state='chua-tai', text_hash=''`, xoá file. `createJob({ story, range: { from: 1, to: 5 } })` → `chapters.length === 3`, `noText === 2`. Mọi chương đều chưa có văn bản → `InputError` khớp `/chưa có nội dung/`.
  - `jobs.test.ts` `a range job over 3635 chapters is created in under a second`: chèn 3.635 hàng bằng một giao dịch, đo `createJob` theo khoảng < 1.000 ms, và `voiceProvider` (giả) chỉ được gọi ≤ 1 lần.
  - `library.test.ts` `uploading text to a locked chapter gives it text`: `updateChapter(id, file)` trên chương `bi-khoa` → `fetch_state === null`, `text_hash !== ''`.
  - `library.test.ts` `the worker fails a chapter without text with a clear message` (dùng `run()` của `test-helpers.ts`): mục job `loi`, `error === "Chương chưa có nội dung."`.
- [ ] **Step 2:** Chạy `npx vitest run src/core/library` → FAIL (`user_version` 9, không có `noText`).
- [ ] **Step 3:** Cài đặt:
  - Migration theo spec 4.1.
  - `chapterStatus` đọc ba cột mới.
  - `createJob` lọc `fetch_state IS NOT NULL` ở cả bốn nhánh và dùng chung `active` + `keys` (một `Map` cho cả lượt).
  - `updateChapter` đặt `fetch_state = NULL, fetch_error = NULL`.
  - `fetchCounts` tính bằng một câu `SELECT ... GROUP BY fetch_state`.
- [ ] **Step 4:** UI: `view.ts` thêm `jobCreatedMessage(r: { chapters: number[]; alreadyDone: number; noText: number }): string`, nối thêm "bỏ qua N chương chưa có nội dung" khi `noText > 0`. Test trong `view.test.ts`.
- [ ] **Step 5:** Chạy `npm run typecheck && npx vitest run` → PASS.
- [ ] **Step 6:** Commit `feat(library): schema 10 (nguồn, trạng thái tải chương); job bỏ qua chương chưa có nội dung`.

