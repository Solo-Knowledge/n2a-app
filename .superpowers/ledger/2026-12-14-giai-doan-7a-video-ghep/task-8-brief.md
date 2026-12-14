### Task 8: Chạy job video trong worker

**Files:**
- Modify: `src/core/library/video.ts` (`runVideoJob`)
- Modify: `src/core/library/worker.ts` (nhánh `kind 'video'`; dùng chung bộ hẹn giờ kiểm tạm dừng, huỷ và mất khoá: tách phần `setInterval` của `runChapter` thành `watch(jobId, itemId | null, halt)` để hai nhánh cùng dùng)
- Modify: `src/core/library/library.ts` (`sweepWork` xoá `.work/video-<id>` của job không ở trạng thái `dang-chay`)
- Modify: `src/core/library/index.ts` (`QueueEvent` thêm 4 sự kiện của spec 4.4)
- Test: `src/core/library/video-job.test.ts`

**Interfaces:**
- Consumes: Task 5, Task 6, Task 7.
- Produces:
  - `runVideoJob(lib, jobId, o: { tools: FfmpegTools; signal: AbortSignal; owns: () => boolean; emit: (e: QueueEvent) => void }): Promise<"done" | "failed" | "lost">`. Bị abort thì ném `signal.reason`; `worker.ts` chuyển lý do thành `pause`, `interrupt` hay `cancel` như với chương.
  - Sự kiện: `video-started { jobId, story }`, `video-progress { jobId, doneMs, totalMs }`, `video-done { jobId, file }`, `video-failed { jobId, error }`.

- [ ] **Step 1: Viết test hỏng.** Dùng `run()` của `test-helpers` với provider fake để có audio thật cho 3 chương, cùng tài nguyên thật từ Task 3.
  - `test("a video job publishes Chương 00001–00003.mp4 + .srt, records videos and cleans .work")`: file có trong `<slug>/video/`; dòng `videos` có `chapters = 3`; `.srt` có mốc cuối > mốc đầu của chương 3; không còn `.work/video-*`; `jobs.status = 'xong'`.
  - `test("a chapter re-rendered or deleted after the job was made fails the job with the list")`: sau `createVideoJob`, đổi văn bản chương 2 rồi chạy. Job `xong-co-loi`, `error` chứa `"Chương 2"`, không có file trong `video/`.
  - `test("an asset removed from disk before the run fails the job")`.
  - `test("pause during ffmpeg → tam-dung, no .part in video/, resume renders from zero to one file")`.
  - `test("cancel during ffmpeg → da-huy, nothing published")`.
  - `test("interrupt (signal) → job back to the head of the queue; sweepWork removes .work/video-*")` (Review Focus 5).
  - `test("two jobs for the same range give '… (2).mp4'")` (Review Focus 4).
  - `test("story deleted while rendering → job xong with note, nothing published")`.
  - `test("audio jobs queued after a video job wait for it (one worker)")`.
- [ ] **Step 2: Chạy** `npx vitest run src/core/library/video-job.test.ts`. Mong đợi: FAIL.
- [ ] **Step 3: Cài đặt** theo 8 bước của spec 4.4. Ghi `progress_ms` vào DB tối đa mỗi giây một lần. Phát hành theo trình tự: `out.part.mp4` → `video/<tên>.part.mp4` → `<tên>.mp4`, làm tương tự cho `.srt`. Bước cuối là giao dịch có `owns()`. Dọn `.work/video-<jobId>` trong `finally`.
- [ ] **Step 4: Chạy** `npx vitest run src/core`. Mong đợi: PASS.
- [ ] **Step 5: Commit** `feat(library): job video trong hàng chờ`.

---

