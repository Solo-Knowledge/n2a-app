### Task 6: Job theo khoảng chương (lõi, IPC)

**Files:**
- Modify: `src/core/library/library.ts` (`createJob`), `src/main/api.ts:362` (thêm `createRangeJob`), `src/shared/ipc.ts`, `src/renderer/src/api.ts`
- Test: `src/core/library/jobs.test.ts`, `src/main/controller.test.ts`

**Interfaces:**
- Consumes: `ChapterStatus.state` (Task 3).
- Produces: `Library.createJob(p: { story?: string; chapters?: number[]; missing?: boolean; range?: { from: number; to: number } }): { jobId: number; chapters: number[]; skipped: { chapterId: number; jobId: number; reason: string }[]; alreadyDone: number }` (`alreadyDone` = 0 ngoài chế độ khoảng); IPC `createRangeJob(story: string, from: number, to: number)` trả cùng kiểu.

- [ ] **Step 1: Write the failing tests** `jobs.test.ts`, trên truyện 5 chương, chương 3 đã render (`co-audio`):
  - `range job 2–5 takes 2, 4, 5 and reports alreadyDone 1`.
  - `range job includes lech and mat-file chapters in the range`.
  - `range job whose chapters all have audio is an InputError "Các chương 3–3 đều đã có audio."`.
  - `range job rejects bad ranges` — `test.each([[0, 2], [3, 2], [1, 6], [1.5, 2], [NaN, 2]])` → `InputError` (Review Focus 3).
  - `range job skips chapters already in another unfinished job` (`skipped` có reason như `createJobFrom`).
  - `range job counts alreadyDone at creation time only` (Review Focus 5): tạo job 1–5 khi chương 3 `co-audio`, đổi tốc độ truyện, chạy queue: chương 3 không chạy (không nằm trong job), các chương khác chạy.
- [ ] **Step 2:** Run `npx vitest run src/core/library/jobs.test.ts -t "range job"` → FAIL.
- [ ] **Step 3:** Implement: `range` cần `story`; kiểm `Number.isInteger(from) && Number.isInteger(to) && 1 <= from <= to <= số chương`, nếu sai thì `InputError("Khoảng chương không hợp lệ: <from>–<to> (truyện có N chương).")`; lấy chương `position BETWEEN from AND to`, tính `chapterStatus` từng chương, lọc `state !== "co-audio"`; nếu rỗng thì `InputError(`Các chương ${from}–${to} đều đã có audio.`)`; còn lại qua `createJobFrom`, gộp `alreadyDone`.
- [ ] **Step 4:** IPC `createRangeJob` (kiểm kiểu bằng `str`/`int` như dòng 362) + test `controller.test.ts`: `createRangeJob goes through to the library`.
- [ ] **Step 5:** Run `npm run typecheck && npx vitest run` → PASS.
- [ ] **Step 6:** Commit `feat(jobs): tạo job audio theo khoảng chương, bỏ qua chương đã có audio`.

