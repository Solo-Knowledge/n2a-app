### Task 6: Dựng video (`renderVideo`)

**Files:**
- Modify: `src/core/media/video.ts`
- Test: `src/core/media/render.test.ts`

**Interfaces:**
- Consumes: Task 2, Task 5.
- Produces:
  - `type RenderInput = { workDir: string; chapters: { file: string; durationMs: number }[]; videos: { path: string; durationS: number }[]; sounds: { path: string; durationS: number }[]; volume: { voice: number; sound: number; original: number }; ffmeta: string; totalMs: number; output: string }`. Các đường dẫn chương là tên tương đối trong `workDir`.
  - `loopList(items: { path: string; durationS: number }[], totalS: number): string`. Là hàm thuần, ra nội dung file concat demuxer (`ffconcat version 1.0`, mỗi dòng `file '<path>'`, `'` trong path thành `'\''`), lặp danh sách theo thứ tự tới khi tổng ≥ `totalS`.
  - `audioGraph(o: { chapters: number; durationsMs: number[]; gapMs: number; volume: RenderInput["volume"]; hasSound: boolean }): string`. Là hàm thuần, ra chuỗi `filter_complex` theo spec 4.4 bước 5, với nhãn ra `[mix]`.
  - `renderVideo(tools, input: RenderInput, o: { onProgress?: (doneMs: number) => void }, signal?): Promise<{ durationS: number; chapters: number }>`. Hàm kiểm `ffmpeg -version` ≥ 7, ghi `video.list`, `sound.list`, `chapters.ffmeta`, `graph.txt` vào `workDir`, chạy ffmpeg với `cwd = workDir`, rồi kiểm kết quả (độ dài sai khác ≤ `DURATION_TOLERANCE_S`, số mốc, có một luồng hình và một luồng tiếng). Sai thì xoá `output` và ném `FfmpegError` kèm lý do tiếng Việt.

- [ ] **Step 1: Viết test hỏng:**
  - Thuần: `loopList` với hai file 4 giây và `totalS = 10` ra 3 dòng (a, b, a). Path `"/x/Hà'n/a.mp4"` được quote thành `file '/x/Hà'\''n/a.mp4'`.
  - Thuần: `audioGraph` với `original: 0` không có nhánh `[0:a]`. Với `hasSound: false` không có nhánh nền. Có `amix=inputs=k:normalize=0:duration=first` (k = số lớp > 0) và `alimiter`.
  - Ffmpeg thật, `test("3 chapters + 2 short sources loop to the voice length with 3 chapter marks")`: 3 mp3 mono 24 kHz (lavfi `sine`, 3,1 / 3,2 / 3,3 giây), 2 video nguồn đã chuẩn hoá mỗi cái 2 giây (bắt buộc quay vòng), một âm thanh nền 2 giây. Độ dài sai khác `totalMs` ≤ 0,5 giây; ffprobe thấy 3 mốc với `start` đúng theo `chapterSpans`; luồng hình là `h264`, đã được chép (bitrate/khung giống nguồn: kiểm số khung ≈ `30·T`).
  - Ffmpeg thật, `test("workDir and source paths with ' and Vietnamese letters work")` (Review Focus 2).
  - `test("abort removes the output")`.
- [ ] **Step 2: Chạy** `npx vitest run src/core/media/render.test.ts`. Mong đợi: FAIL.
- [ ] **Step 3: Cài đặt.**
  - Đầu vào 0 là `video.list` (`-f concat -safe 0`), đầu vào 1 là `sound.list` (khi có, cũng `-f concat -safe 0`), sau đó là từng mp3 chương. ffmeta là đầu vào cuối.
  - Đầu ra: `-map 0:v -map [mix] -c:v copy -c:a aac -b:a 160k -ar 48000 -ac 2 -map_chapters <idx ffmeta> -map_metadata -1 -t <T> -progress pipe:1 -nostats`.
  - Chuỗi lọc đã được thử tay với ffmpeg 7.0.2 (xem spec 4.4): mỗi chương `aresample=48000,aformat=channel_layouts=stereo,apad=whole_dur=<d+gap>,atrim=0:<d+gap>`; chương cuối không cộng `gap`; nối bằng `concat=n=N:v=0:a=1`.
- [ ] **Step 4: Chạy lại.** Mong đợi: PASS. In ra log thời gian dựng một video 1 giờ (60 chương giả, mỗi chương 60 giây); test này chỉ chạy khi có `N2A_PERF=1`.
- [ ] **Step 5: Commit** `feat(media): dựng video ghép bằng chép thẳng luồng hình`.

---

