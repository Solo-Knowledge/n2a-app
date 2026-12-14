### Task 2: Chuẩn hoá và probe tài nguyên (`core/media/video.ts`)

**Files:**
- Create: `src/core/media/video.ts`
- Create: `src/core/media/test-media.ts` (helper chỉ dành cho test, tạo file bằng lavfi)
- Test: `src/core/media/video.test.ts`

**Interfaces:**
- Consumes: `FfmpegTools`, `FfmpegError` và helper `run` nội bộ của `ffmpeg.ts`. Export `run` thành `runTool(name, path, args, signal?)` để dùng lại; không viết `spawn` thứ hai.
- Produces:
  - các hằng số của Global Constraints;
  - `type AssetInfo = { durationS: number; hasVideo: boolean; hasAudio: boolean; width?: number; height?: number; fps?: number }`;
  - `probeAsset(tools, path, signal?): Promise<AssetInfo>`;
  - `normalizeVideo(tools, o: { input: string; output: string; onProgress?: (doneS: number, totalS: number) => void }, signal?): Promise<{ durationS: number }>`;
  - `normalizeSound(tools, o: { input: string; output: string; onProgress?: (doneS: number, totalS: number) => void }, signal?): Promise<{ durationS: number }>`;
  - lỗi người dùng đọc được: `class AssetInvalid extends Error`, với thông điệp "File không có hình.", "File không có tiếng.", "Quá ngắn (dưới 2 giây).", "Không đọc được file.";
  - `test-media.ts`: `makeMedia(tools, path, o: { seconds: number; w?: number; h?: number; fps?: number; audio?: "none" | "short" | "full"; tone?: number }): Promise<void>`.

- [ ] **Step 1: Viết test hỏng** (dùng `getTools()`, thư mục tạm):
  - `test("normalizeVideo makes 1280x720 30fps h264 + aac 48k stereo of the same length")`: nguồn 640×480, 25 fps, 3 giây, `audio: "full"`. Probe kết quả: `width 1280`, `height 720`, `fps 30`, codec hình `h264`, `pix_fmt yuv420p`, codec tiếng `aac`, `48000`, 2 kênh; `|durationS − 3| < 0.1`.
  - `test("a portrait source without sound is cropped to 1280x720 and gets a silent track as long as the picture")`: nguồn 720×1280, `audio: "none"`. Kết quả có tiếng; độ dài luồng tiếng sai khác độ dài luồng hình ≤ 1/30 giây.
  - `test("sound shorter than the picture is padded to the picture's length")`: `audio: "short"` (tiếng chỉ 1 giây trong 3 giây). Kiểm như trên.
  - `test("every normalized file starts with a key frame and has a key frame every 60 frames")`: ffprobe `-show_frames -select_streams v` với `key_frame`; khung 0, 60, … là khung khoá.
  - `test("two normalized files concat with -c copy without errors")`: concat demuxer hai file, `-c copy` ra mp4, probe độ dài ≈ tổng.
  - `test("normalizeSound turns an mp3 into aac 48k stereo m4a")`.
  - `test("rejects: no picture, too short, not media")`: `AssetInvalid` với đúng thông điệp. Không có file `output` hay `.part` nào còn lại.
  - `test("abort stops the encode and leaves no output")`: abort sau `onProgress` đầu tiên.
- [ ] **Step 2: Chạy** `npx vitest run src/core/media/video.test.ts`. Mong đợi: FAIL (module chưa có).
- [ ] **Step 3: Cài đặt** theo bảng spec 4.1:
  - **Chuỗi lọc hình:** `scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,setsar=1,fps=30`.
  - **Tiếng:** `apad`, cắt bằng `-t <độ dài hình>`.
  - **Độ dài hình:** probe trước, lấy độ dài luồng hình. Không có luồng hình thì ném `AssetInvalid`.
  - **Nguồn không có tiếng:** thêm đầu vào `-f lavfi -i anullsrc=r=48000:cl=stereo`.
  - **Tiến độ:** `-progress pipe:1 -nostats`, đọc `out_time_us`.
  - **Ghi file:** vào `output`; bên gọi lo việc đặt tên `.part`. Lỗi hay bị abort thì xoá `output`.
  - **Kiểm kết quả:** `probeAsset` kết quả; dưới `ASSET_MIN_S` thì xoá và ném lỗi.
- [ ] **Step 4: Chạy** `npx vitest run src/core/media`. Mong đợi: PASS.
- [ ] **Step 5: Commit** `feat(media): chuẩn hoá video nguồn và âm thanh nền`.

---

