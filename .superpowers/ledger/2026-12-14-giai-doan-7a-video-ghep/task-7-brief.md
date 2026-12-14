### Task 7: Xem trước khoảng, tạo job, danh sách video (`core/library/video.ts`)

**Files:**
- Create: `src/core/library/video.ts`
- Modify: `src/core/library/library.ts`: uỷ quyền; `jobSummary`, `getJob` và `jobLabels` nhận ra `kind 'video'`; `retryJob` cho job video (về `cho`, xoá `error`, `progress_ms`); `cancelJob` giữ như cũ. Thêm `videoDir(slug)` và `ensureVideoDir(slug)`.
- Modify: `src/core/library/job-page.ts` (`jobScope` cho `kind 'video'` → `"Video · chương a–b"`)
- Test: `src/core/library/video.test.ts`

**Interfaces:**
- Consumes: Task 1, Task 3 (`assetsInUse`, `listAssets`).
- Produces:
  - `type VideoMix = { videos: number[]; sounds: number[]; voice: number; sound: number; original: number }`;
  - `DEFAULT_MIX: VideoMix = { videos: [], sounds: [], voice: 100, sound: 25, original: 0 }`;
  - `type RangeChapter = { id: number; position: number; title: string; reason?: string }`;
  - `videoPreview(lib, slug, from, to): { ready: RangeChapter[]; needAudio: RangeChapter[]; skipped: RangeChapter[]; durationS: number; mix: VideoMix; sameRangeJob: number | null }`:
    - `reason` của `needAudio` là `"chưa có audio"` hoặc `"audio lệch"`;
    - `reason` của `skipped` là nhãn trạng thái tải sẵn có (`"bị khoá"`, `"chưa tải"`, `"lỗi tải"`, `"không còn ở nguồn"`);
    - `mix` là `stories.video_mix` đã lọc id không còn hoặc không `san-sang`, hoặc `DEFAULT_MIX`.
  - `createVideoJob(lib, slug, o: { from: number; to: number; mix: VideoMix }): { jobId: number }`. Kiểm theo spec 4.3. Lỗi là `InputError`:
    - "Còn N chương chưa có audio khớp."
    - "Không có chương nào có audio trong khoảng này."
    - "Cần ít nhất một video nguồn."
    - "Tài nguyên #id chưa sẵn sàng."
    - "Âm lượng phải từ 0 đến 200."

    Hàm ghi `jobs` (`kind 'video'`, `closed = 1`), `video_jobs` và `stories.video_mix` trong một giao dịch.
  - `listVideos(lib, slug): { id: number; file: string; fromPos: number; toPos: number; chapters: number; durationS: number; createdAt: number; missing: boolean }[]`, mới nhất trước;
  - `dropVideo(lib, id)`: chỉ cho dòng `missing`, ngược lại ném `InputError`;
  - `videoFileName(lib, storyId, slug, from, to): string`: tên chưa bị dùng, kiểm cả đĩa lẫn bảng `videos`.

- [ ] **Step 1: Viết test hỏng** (truyện 6 chương, đặt trạng thái chương bằng SQL trực tiếp như các test 6b):
  - Chương 1–3 `co-audio`, chương 4 audio lệch (đổi `text_hash`), chương 5 `fetch_state 'bi-khoa'`, chương 6 chưa có audio. `videoPreview(1,6)` cho `ready` [1,2,3], `needAudio` [4 "audio lệch", 6 "chưa có audio"], `skipped` [5 "bị khoá"], `durationS = Σd + 2·1,5`.
  - `createVideoJob` bị từ chối khi `needAudio` không rỗng, được nhận cho khoảng 1–3. Dòng `video_jobs.chapter_ids` là `[id1,id2,id3]` và `stories.video_mix` được ghi.
  - Âm lượng 205 hoặc `videos: []` bị từ chối.
  - `videoPreview` lọc bỏ id tài nguyên đã xoá khỏi `mix` đã nhớ.
  - `sameRangeJob` trả id job video đang chờ cùng khoảng.
  - `videoFileName` cho `Chương 00001–00003`; khi file đó đã có thì cho `Chương 00001–00003 (2)` (Review Focus 4, phần đặt tên).
  - `listVideos` báo `missing: true` khi file đã bị xoá tay; `dropVideo` bỏ được dòng đó.
  - `listJobs`/`jobPage` hiện job video với phạm vi `"Video · chương 1–3"`.
- [ ] **Step 2: Chạy** `npx vitest run src/core/library/video.test.ts`. Mong đợi: FAIL.
- [ ] **Step 3: Cài đặt.** Xem trước và tạo job dùng chung một hàm phân loại; `createVideoJob` chạy hàm đó lại trong giao dịch. Quy tắc "lệch" lấy từ `reasonsFor`/`chapterStatus` sẵn có, không viết lại.
- [ ] **Step 4: Chạy** `npx vitest run src/core/library`. Mong đợi: PASS.
- [ ] **Step 5: Commit** `feat(library): xem trước khoảng chương và tạo job video`.

---

