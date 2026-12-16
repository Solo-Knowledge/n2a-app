### Task 2: Dựng bản nghe thử trong core

**Files:**
- Modify: `src/core/media/video.ts`, `src/core/library/video.ts`, `src/core/library/index.ts` (export `previewMix`)
- Test: `src/core/media/render.test.ts`, `src/core/library/video-job.test.ts`

**Interfaces:**
- Consumes: `audioGraph`, `loopList`, `runTool`, `classify`, `assetDir`.
- Produces:
  - `renderMixPreview(tools: FfmpegTools, o: { workDir: string; chapter: { file: string; durationMs: number }; videos: { path: string; durationS: number }[]; sounds: { path: string; durationS: number }[]; volume: RenderInput["volume"] }, signal?: AbortSignal): Promise<Buffer>`;
  - `previewMix(lib: Library, slug: string, o: { from: number; to: number; mix: VideoMix }, p: { tools: FfmpegTools; signal?: AbortSignal }): Promise<{ data: Buffer; position: number; title: string }>`;
  - hàm nội bộ `checkMix(lib, mix): void` tách từ `createVideoJob`: hai lỗi "Âm lượng phải từ 0 đến 200." và "Tài nguyên #N chưa sẵn sàng.". `createVideoJob` gọi nó, giữ nguyên thứ tự và câu chữ lỗi hiện có.

- [ ] **Step 1: Viết test hỏng cho `renderMixPreview`** trong `render.test.ts` (ghi Buffer ra file rồi đọc bằng `probe`):
  - `test("a long chapter gives 30 s of mp3")`: chương 40 giây, có nền. Codec `mp3`, `|duration − 30| < 0.2`.
  - `test("a chapter shorter than 30 s gives its own length")`: chương 5 giây. `|duration − 5| < 0.2`.
  - `test("original > 0 without any source video still renders")`: `videos: []`, `original: 50`. `|duration − 5| < 0.2`.
  - `test("preview works in a path with ' and Vietnamese letters")`: thư mục `Hà'n Việt`, có cả video và nền.
- [ ] **Step 2: Chạy** `npx vitest run src/core/media/render.test.ts`. Mong đợi: FAIL.
- [ ] **Step 3: Cài đặt `renderMixPreview`.**
  - `ms = Math.min(chapter.durationMs, PREVIEW_S * 1000)`; gọi `audioGraph({ chapters: 1, durationsMs: [ms], gapMs: 0, … })`.
  - `audioGraph` đánh số đầu vào là 0 = video, 1 = nền, rồi tới chương. Khi `videos` rỗng hoặc `original = 0` thì đầu vào 0 là `-f lavfi -i anullsrc=r=48000:cl=stereo`, và truyền `original: 0`.
  - Danh sách lặp ghi vào `workDir` (`video.list`, `sound.list`). Chuỗi lọc ngắn nên truyền thẳng bằng `-filter_complex`, không cần `graphOptionOf`.
  - Đầu ra: `-map [mix] -c:a libmp3lame -b:a 160k -t <ms/1000> -f mp3 pipe:1`. Trả Buffer của `runTool`. Buffer rỗng thì ném `FfmpegError("Không tạo được bản nghe thử.")`.
- [ ] **Step 4: Chạy lại** lệnh ở Step 2. Mong đợi: PASS.
- [ ] **Step 5: Viết test hỏng cho `previewMix`** trong `video-job.test.ts` (dùng `setup()` có sẵn):
  - `test("previewMix uses the first ready chapter and leaves nothing behind")`: khoảng 1–3; `position === 1`, `data.length > 0`; không có mục `preview-*` trong `.work`; số dòng `jobs` không đổi; `stories.video_mix` vẫn `NULL`.
  - `test("previewMix works without a source video")`: `videos: []`.
  - `test("previewMix refuses a bad volume, an asset not ready, and a range with no audio")`: lần lượt "Âm lượng phải từ 0 đến 200.", "Tài nguyên #9999 chưa sẵn sàng.", "Không có chương nào có audio trong khoảng này.".
  - `test("previewMix reports a missing file in Vietnamese")`: xoá file của tài nguyên nền trong `_assets/sound/`, dòng DB giữ nguyên. Mong đợi `InputError("Không tìm thấy file của tài nguyên \"nhac\".")`.
  - `test("an aborted previewMix removes its folder")`: `AbortController` đã abort trước khi gọi; hàm reject, không còn `preview-*`.
- [ ] **Step 6: Chạy** `npx vitest run src/core/library/video-job.test.ts`. Mong đợi: FAIL.
- [ ] **Step 7: Cài đặt `previewMix`.** Thứ tự:
  1. `checkMix`, rồi kiểm khoảng chương như `createVideoJob` ("Khoảng chương không hợp lệ."), rồi `classify`. Chương cần audio trong khoảng **không** chặn nghe thử.
  2. Lấy đường dẫn và độ dài tài nguyên từ bảng `assets`. Thiếu file thì báo lỗi như Step 5.
  3. Tạo `.work/preview-<randomUUID()>/`, chép mp3 của chương vào `c.mp3`. Phải chép vì trên Windows file đang mở sẽ chặn worker đổi tên. `copyFile` gặp `ENOENT` thì ném `InputError("Không tìm thấy file audio của chương N.")`.
  4. Gọi `renderMixPreview`. `finally` xoá thư mục.

  App chết giữa chừng thì không cần thêm gì: `sweepWork` xoá ngay mọi thư mục không phải id chương trong `.work`.
- [ ] **Step 8: Chạy** `npx vitest run src/core/library src/core/media src/boundaries`. Mong đợi: PASS.
- [ ] **Step 9: Commit** `feat(library): dựng bản nghe thử 30 giây của video ghép`.

---

