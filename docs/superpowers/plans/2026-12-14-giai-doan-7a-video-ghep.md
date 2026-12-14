# Giai đoạn 7a — Video ghép (làm trọn một đường): Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Người dùng thêm video nguồn và âm thanh nền vào kho, rồi từ màn hình truyện tạo một `.mp4` ghép một khoảng chương (có mốc chương và `.srt` nối liền) bằng một job trong hàng chờ.

**Architecture:**
- Schema 12 thêm `assets`, `video_jobs`, `videos` và `stories.video_mix`.
- `core/media/video.ts` lo ffmpeg: chuẩn hoá, probe và dựng video. Các hàm dựng đối số là hàm thuần.
- `core/library/assets.ts` lo kho tài nguyên. Việc chuẩn hoá được suy ra từ DB và chạy ở main qua `Controller`, theo mẫu `runDownloads`.
- `core/library/video.ts` lo xem trước khoảng, tạo job video và chạy job đó. Worker gọi nó khi gặp job `kind = 'video'`.
- Renderer thêm tab "Tài nguyên", hộp "Tạo video", mục "Video đã tạo" và dòng job video.

**Tech Stack:** TypeScript, `node:sqlite`, ffmpeg 7.0.2 (`ffmpeg-static`), Electron, React, Vitest, Playwright (e2e flows).

**Spec:** [docs/superpowers/specs/2026-12-14-giai-doan-7-video-ghep-design.md](../specs/2026-12-14-giai-doan-7-video-ghep-design.md). Đọc spec trước. Plan này chỉ phủ **7a**; nghe thử 30 giây và phần đo thật (spec 4.6) là 7b, có plan riêng sau khi 7a merge.

## Global Constraints

- Schema mới là **12**: thêm phần tử thứ tư vào `MIGRATIONS` (`src/core/library/store.ts`), dùng đúng SQL của spec 4.2. Không sửa phần tử cũ. `LibraryTooNew` khi > 12.
- Kho nằm ở `<thư viện>/_assets/video/<id>.mp4` và `<thư viện>/_assets/sound/<id>.m4a` (**`_assets`**, không phải `assets`).
- Hằng số export từ `src/core/media/video.ts`:
  - `VIDEO_W = 1280`, `VIDEO_H = 720`, `VIDEO_FPS = 30`, `VIDEO_GOP = 60`, `VIDEO_CRF = 23`, `VIDEO_PRESET = "veryfast"`;
  - `MIX_RATE = 48000`, `ASSET_AUDIO_KBPS = 128`, `OUT_AUDIO_KBPS = 160`;
  - `ASSET_MIN_S = 2`, `CHAPTER_GAP_MS = 1500`, `DURATION_TOLERANCE_S = 0.5`.
- Âm lượng là số nguyên 0..200 (%), bước 5. Mặc định `{ voice: 100, sound: 25, original: 0 }`. Lớp có âm lượng 0 không đưa vào trộn.
- Tên video: `Chương ${pad5(from)}–${pad5(to)}` (en dash U+2013). Trùng tên thì thêm ` (2)`, ` (3)`… Không bao giờ ghi đè.
- Mọi đầu ra: ghi `.part.*` rồi đổi tên. Không có file `.part` nào được còn lại trong `video/` hay `_assets/` sau khi job hoặc lượt chuẩn hoá kết thúc, kể cả khi lỗi hay bị ngắt.
- `core/media` không import `core/library`. `core/library` không import Electron. Renderer không gửi đường dẫn file tuỳ ý: mọi lệnh chọn file chạy trong main (`Dialogs`).
- **Test không commit file media.** Video và âm thanh mẫu được tạo trong test bằng `lavfi` (`testsrc2`, `sine`, `anullsrc`), qua helper `makeMedia` (Task 2).
- Chữ hiện cho người dùng bằng tiếng Việt, theo câu chữ trong spec 4.1, 4.3 và 4.4.
- Chuỗi lọc ffmpeg ghi ra file và truyền bằng `-/filter_complex <file>`. Lúc bắt đầu job, kiểm `ffmpeg -version` ≥ 7; thấp hơn thì job lỗi "Cần ffmpeg 7 trở lên".

## Review Focus

1. **Tiêu đề chương chứa `=`, `;`, `#`, `\`, xuống dòng hoặc dấu tiếng Việt.** Mong đợi: ffmeta được thoát đúng, mốc chương hiện đúng tiêu đề, ffmpeg không lỗi. Test ở Task 5.
2. **Thư mục thư viện có dấu `'`, khoảng trắng hoặc chữ tiếng Việt** (ví dụ `D:\Truyện của Hà'\`). Mong đợi: danh sách concat được quote đúng (`file '…'`, `'` → `'\''`), job chạy được. Test ở Task 6.
3. **Video nguồn dọc (720×1280), không có tiếng, hoặc có tiếng ngắn hơn hình.** Mong đợi: kết quả 1280×720 và có luồng tiếng dài đúng bằng luồng hình (sai khác ≤ 1 khung). Test ở Task 2.
4. **Hai job video cùng truyện, cùng khoảng, chạy lần lượt.** Mong đợi: file thứ hai tên `… (2).mp4`, cả hai dòng có trong "Video đã tạo". Test ở Task 7.
5. **Thoát app giữa lúc chuẩn hoá hoặc giữa lúc dựng video.** Mong đợi: mở lại thì tài nguyên quay về `cho` và làm lại, job về đầu hàng chờ, không còn `.part`, `.work/video-*` được dọn. Test ở Task 3 và Task 8.

---

### Task 1: Schema 12

**Files:**
- Modify: `src/core/library/store.ts` (`MIGRATIONS`)
- Modify: `src/core/library/test-helpers.ts` (thêm `makeV11Library`)
- Modify: `scripts/smoke.mjs`
- Test: `src/core/library/open.test.ts`

**Interfaces:**
- Produces: `SCHEMA_VERSION === 12`; các bảng `assets`, `video_jobs`, `videos` và cột `stories.video_mix` (spec 4.2); `makeV11Library(root, seed?, o?)` (dừng ở bước 3).

- [ ] **Step 1: Viết test hỏng** `test.each([false, true])("a phase-6b library (schema 11) is lifted to 12 (wal=%s)")` trong `open.test.ts`:
  - dựng thư viện bằng `makeV11Library` với một truyện, rồi mở bằng `makeLibrary`;
  - kiểm `user_version = 12`, truyện còn nguyên với `video_mix IS NULL`, ba bảng mới tồn tại và đều rỗng;
  - sửa các chỗ đang kỳ vọng `toBe(11)` thành `SCHEMA_VERSION`.
- [ ] **Step 2: Chạy** `npx vitest run src/core/library/open.test.ts`. Mong đợi: FAIL (`makeV11Library` chưa có).
- [ ] **Step 3: Thêm bước 3 (11 → 12) vào `MIGRATIONS`** với SQL của spec 4.2. Comment đầu bước: `// Step 3 (11 -> 12): asset store and composed videos (phase 7).` Thêm `makeV11Library` (`createDbAtStep(..., 3, ...)`).
- [ ] **Step 4: Smoke.** `scripts/smoke.mjs`: `"nâng 9 → 11"` đổi thành `"nâng 9 → 12"`, `userVersion === 12`.
- [ ] **Step 5: Chạy** `npx vitest run src/core/library && npm run build:app && npm run build:e2e-tools && npm run smoke`. Mong đợi: tất cả xanh.
- [ ] **Step 6: Commit** `feat(library): schema 12 cho kho tài nguyên và video ghép`.

---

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

### Task 3: Kho tài nguyên trong core (`core/library/assets.ts`)

**Files:**
- Create: `src/core/library/assets.ts`
- Modify: `src/core/library/library.ts` (thêm `assetDir(kind)`; `sweepWork` gọi dọn `.part` của kho; uỷ quyền vài dòng)
- Modify: `src/core/library/index.ts` (export)
- Test: `src/core/library/assets.test.ts`

**Interfaces:**
- Consumes: Task 1 (bảng `assets`), Task 2 (`normalizeVideo`, `normalizeSound`, `AssetInvalid`).
- Produces:
  - `type AssetKind = "video" | "sound"`;
  - `type AssetState = "cho" | "dang-xu-ly" | "san-sang" | "loi"`;
  - `type Asset = { id: number; kind: AssetKind; name: string; state: AssetState; durationS: number | null; error: string | null; progress: number | null }` (`progress` 0..1, chỉ khi `dang-xu-ly`, giữ trong bộ nhớ);
  - `addAssets(lib, kind, paths: string[]): Asset[]`. `name` là tên file không đuôi, NFC. Đường dẫn không tồn tại thì ném `InputError`.
  - `listAssets(lib, kind?): Asset[]`, theo `added_at, id`;
  - `renameAsset(lib, id, name)`. Tên trim, rỗng thì `InputError`, dài tối đa 120 ký tự.
  - `removeAsset(lib, id): Promise<void>`. Tài nguyên đang được dùng bởi job video chưa xong thì ném `InputError("Đang được dùng bởi job video #N. Huỷ job đó trước.")`. Lỗi xoá file thì ghi vào `pending_deletes`.
  - `retryAsset(lib, id)`: `loi` → `cho`. Không còn `src_path` thì ném `InputError("Không còn file gốc, hãy thêm lại.")`.
  - `resetInterruptedAssets(lib)`: `dang-xu-ly` → `cho` và xoá mọi `_assets/*/*.part.*`. `openLibrary` gọi hàm này.
  - `runAssetPrep(lib, o: { tools: FfmpegTools; signal?: AbortSignal; onEvent?: (e: AssetEvent) => void }): Promise<void>`. Hàm làm lần lượt các dòng `cho` theo `id` cho tới khi hết, hoặc tới khi bị abort.
  - `type AssetEvent = { event: "asset-progress"; id: number; progress: number } | { event: "asset-done"; id: number } | { event: "asset-failed"; id: number; error: string }`.
  - Hàm nội bộ `assetsInUse(lib): Map<number, number>` (asset id → job id) đọc `video_jobs.mix` của job ở trạng thái `cho`, `dang-chay` hoặc `tam-dung`. Task 7 cũng dùng hàm này.

- [ ] **Step 1: Viết test hỏng:**
  - `test("an added video is normalized in the background and becomes san-sang")`: `addAssets` → `state 'cho'` → `runAssetPrep` → `state 'san-sang'`, `durationS ≈ 3`, file `_assets/video/<id>.mp4` tồn tại, `src_path IS NULL`, có sự kiện `asset-done`.
  - `test("a broken file ends in loi with the reason and leaves no file")`.
  - `test("source file removed before prep → loi 'Không tìm thấy file gốc'")`.
  - `test("prep interrupted (abort) → reopening sets dang-xu-ly back to cho and removes .part files")` (Review Focus 5).
  - `test("rename changes only the display name")`.
  - `test("remove is refused while an unfinished video job uses the asset, allowed after cancel")`: chèn tay dòng `jobs` (`kind 'video'`, `cho`) cùng dòng `video_jobs` có `mix` chứa id đó.
  - `test("a slug can never collide with _assets")`: `slugify("Assets") !== "_assets"` và `validateCustomSlug("_assets")` ném lỗi.
- [ ] **Step 2: Chạy** `npx vitest run src/core/library/assets.test.ts`. Mong đợi: FAIL.
- [ ] **Step 3: Cài đặt.** Đặt `dang-xu-ly` trong một giao dịch ngắn. Ghi vào `<id>.part.<ext>`, đổi tên, rồi cập nhật `state`, `file`, `duration` và đặt `src_path = NULL` trong một giao dịch. Bắt `AssetInvalid` và `FfmpegError` → `loi` (thông điệp `AssetInvalid` giữ nguyên; lỗi ffmpeg thành "Không đọc được file."). Bị abort thì để dòng `dang-xu-ly`; lần mở sau `resetInterruptedAssets` lo.
- [ ] **Step 4: Chạy** `npx vitest run src/core/library`. Mong đợi: PASS.
- [ ] **Step 5: Commit** `feat(library): kho tài nguyên video nguồn và âm thanh nền`.

---

### Task 4: Kho trong app — IPC, vòng nền, tab "Tài nguyên"

**Files:**
- Modify: `src/main/controller.ts` (`Dialogs.pickVideoFiles/pickSoundFiles`; `scheduleAssetPrep`, chạy khi mở thư viện và sau `addAssets`/`retryAsset`; abort và chờ trước khi đóng thư viện, như `stopSweep`)
- Modify: `src/main/api.ts`, `src/main/index.ts` (hộp chọn file), `src/shared/ipc.ts` (`AppEvent` thêm `{ type: "assets"; event: AssetEvent }`)
- Create: `src/renderer/src/AssetsScreen.tsx`
- Modify: `src/renderer/src/Sidebar.tsx`, `App.tsx` (tab `"assets"`, nhãn "Tài nguyên", icon `Clapperboard` từ `lucide-react`, đứng sau "Job"), `src/renderer/src/api.ts`, `view.ts` (`assetStateLabel(a: Asset): string`, `formatDuration(s: number): string` → `"4:12:00"` / `"3:05"`)
- Test: `src/main/controller.test.ts`, `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: Task 3.
- Produces lệnh IPC:
  - `listAssets()`;
  - `addAssets(kind)`: main mở hộp chọn, `multiSelections`. Bộ lọc video gồm `mp4 mkv mov webm avi m4v`; âm thanh gồm `mp3 m4a wav ogg flac opus aac`. Trả về `Asset[]` vừa thêm, hoặc `[]` khi người dùng huỷ.
  - `renameAsset(id, name)`, `removeAsset(id)`, `retryAsset(id)`.

- [ ] **Step 1: Viết test hỏng** trong `controller.test.ts` (dialog giả trả về file do `makeMedia` tạo):
  - `test("addAssets picks files in main, normalizes them in the background and pushes assets events")`;
  - `test("closing the library aborts asset prep and awaits it")`.

  Trong `view.test.ts`, test `assetStateLabel` (`"Đang chờ"`, `"Đang chuẩn hoá 42%"`, `"Sẵn sàng"`, `"Lỗi: <lý do>"`) và `formatDuration`.
- [ ] **Step 2: Chạy** `npx vitest run src/main src/renderer/src/view.test.ts`. Mong đợi: FAIL.
- [ ] **Step 3: Cài đặt** phần main/IPC, rồi `AssetsScreen`:
  - hai khối "Video nguồn" và "Âm thanh nền";
  - mỗi dòng: tên (sửa tại chỗ), thời lượng, trạng thái, "Thử lại" (khi `loi`), "Xoá" (hỏi trước qua hộp xác nhận có sẵn trong `kit.tsx`);
  - nút "Thêm video…" và "Thêm âm thanh…";
  - dùng class có sẵn trong `styles.css`; `style-guard.test.ts` phải còn xanh.
- [ ] **Step 4: Chạy** `npm run typecheck && npx vitest run`. Mong đợi: PASS.
- [ ] **Step 5: Commit** `feat(app): tab Tài nguyên và chuẩn hoá ở nền`.

---

### Task 5: Mốc chương và phụ đề nối liền (thuần)

**Files:**
- Create: `src/core/media/timeline.ts`
- Modify: `src/core/subtitles/srt.ts` (thêm `parseSrt`, `concatSrt`)
- Test: `src/core/media/timeline.test.ts`, `src/core/subtitles/srt.test.ts`

**Interfaces:**
- Produces:
  - `type ChapterSpan = { title: string; startMs: number; endMs: number }`;
  - `chapterSpans(parts: { title: string; durationMs: number }[], gapMs = CHAPTER_GAP_MS): { spans: ChapterSpan[]; totalMs: number }`. Mọi chương trừ chương cuối có `endMs = startMs + durationMs + gapMs`; chương cuối có `endMs = startMs + durationMs` và `totalMs` bằng giá trị đó. Số nguyên mili giây: `durationMs = Math.round(audio_duration * 1000)`.
  - `ffmetadata(spans: ChapterSpan[]): string`. Bắt đầu bằng `;FFMETADATA1\n`; mỗi chương một khối `[CHAPTER]`, `TIMEBASE=1/1000`, `START`, `END`, `title=`. Ký tự `=`, `;`, `#`, `\` và `\n` được thoát bằng `\`.
  - `parseSrt(text: string): Cue[]`. Đọc lại đúng định dạng `formatSrt` ghi ra, chấp nhận CRLF và BOM.
  - `concatSrt(parts: { srt: string; offsetMs: number }[]): string`. Cộng `offsetMs` vào mọi mốc, đánh số lại từ 1, rồi gọi `formatSrt`.

- [ ] **Step 1: Viết test hỏng:**
  - `chapterSpans([{d:1000},{d:2000},{d:500}])` cho `[0–2500, 2500–6000, 6000–6500]`, `totalMs = 6500`.
  - Một chương thì không có khoảng lặng.
  - **20 chương** có độ dài lẻ (`1234.567 s`…): `spans[19].startMs` bằng đúng `Σ round(d·1000) + 19·1500`.
  - `ffmetadata` với tiêu đề `"Chương 3: A=B; #1 \\ x\ny"` cho ra `title=Chương 3: A\=B\; \#1 \\ x\` + xuống dòng + `y` (Review Focus 1).
  - Chạy ffmpeg thật: một file lavfi 7 giây, gắn ffmeta đó bằng `-map_chapters`, rồi ffprobe `-show_chapters` đọc lại đúng tiêu đề gốc.
  - `concatSrt`: hai srt, cái thứ hai có offset 2500, ra đúng mốc và số thứ tự 1..n. `parseSrt(formatSrt(cues))` trả lại đúng `cues`.
- [ ] **Step 2: Chạy** `npx vitest run src/core/media/timeline.test.ts src/core/subtitles`. Mong đợi: FAIL.
- [ ] **Step 3: Cài đặt** các hàm trên.
- [ ] **Step 4: Chạy lại.** Mong đợi: PASS.
- [ ] **Step 5: Commit** `feat(media): mốc chương và phụ đề nối liền`.

---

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

### Task 9: Giao diện tạo video, danh sách video, dòng job

**Files:**
- Create: `src/renderer/src/VideoDialog.tsx`
- Modify: `src/renderer/src/StoryScreen.tsx` (nút "Tạo video"; mục "Video đã tạo"), `JobsScreen.tsx` (dòng và chi tiết job video), `view.ts` (`chapterRuns(positions: number[]): string` → `"7, 12, 18–20"`; `videoButtonLabel(skipped: number): string` → `"Tạo video"` / `"Tạo video (bỏ qua 3 chương)"`; `videoProgressLabel(doneMs, totalMs)` → `"1:12:05 / 4:12:00"`)
- Modify: `src/main/api.ts`, `src/renderer/src/api.ts` (`videoPreview`, `createVideoJob`, `listVideos`, `dropVideo`, `openVideoFolder`)
- Modify: `src/main/queue-notify.ts` (`video-done` và `video-failed` → thông báo khi cửa sổ ẩn: "Đã tạo video <tên>", "Tạo video lỗi: <lý do>")
- Modify: hộp xác nhận xoá truyện (thêm "và N video" khi có)
- Test: `src/renderer/src/view.test.ts`, `src/main/queue-notify.test.ts`, `src/main/controller.test.ts`

**Interfaces:**
- Consumes: Task 4 (`listAssets`, `addAssets`), Task 7, Task 8 (sự kiện).

- [ ] **Step 1: Viết test hỏng:**
  - `chapterRuns([7,12,18,19,20])` cho `"7, 12, 18–20"`;
  - `videoButtonLabel`, `videoProgressLabel`;
  - `queue-notify` cho hai sự kiện mới;
  - `controller.test.ts`: `createVideoJob` qua API rồi chờ sự kiện `video-done`; `listVideos` có một dòng.
- [ ] **Step 2: Chạy** `npx vitest run src/renderer src/main`. Mong đợi: FAIL.
- [ ] **Step 3: Cài đặt `VideoDialog`** theo bản vẽ ở spec 4.3:
  - đóng qua `useCloseGuard`;
  - gọi lại `videoPreview` khi khoảng đổi (debounce 300 ms) và khi có sự kiện `changed`;
  - "Tạo audio N chương" gọi `createJob` với các id trong `needAudio`;
  - hai danh sách hình và nền: thêm từ kho (menu chọn tài nguyên `san-sang`) hoặc từ file (`addAssets`), nút ↑↓✕;
  - ba thanh trượt `type=range` (0..200, bước 5);
  - tài nguyên đang chuẩn hoá hiện nhãn trạng thái, và nút tạo tắt tới khi mọi tài nguyên `san-sang`;
  - không có nút "Nghe thử" ở 7a.

  Mục "Video đã tạo" và dòng job theo spec 4.4–4.5.
- [ ] **Step 4: Chạy** `npm run typecheck && npx vitest run`. Mong đợi: PASS.
- [ ] **Step 5: Commit** `feat(app): hộp Tạo video và danh sách video đã tạo`.

---

### Task 10: E2e và tài liệu

**Files:**
- Create: `scripts/e2e/flows/video.mjs`; thêm vào `scripts/e2e/flows/run-all.mjs`
- Modify: `scripts/e2e/lib/lib-tools.ts` (nếu cần tạo file media cho e2e, dùng lại `makeMedia`)
- Modify: `docs/ROADMAP.md` (bố cục `_assets/`; checklist giai đoạn 7 chia 7a/7b; dòng "Spec / plan"; nhật ký định hướng), `AGENTS.md` (một gạch đầu dòng "Video ghép (phase 7a)": schema 12, `_assets`, module, e2e), `docs/thiet-ke-he-thong.md` (bản đồ module)

- [ ] **Step 1: Viết flow** `video.mjs` theo spec 5 (e2e): truyện 3 chương được tạo audio bằng provider fake → tab "Tài nguyên" → thêm một video và một âm thanh (thay `dialog.showOpenDialog` bằng `app.evaluate` như `scripts/e2e/app.mjs:365`, trả về file do `makeMedia` tạo) → chờ "Sẵn sàng" → màn hình truyện → "Tạo video" → chờ job xong → thấy một dòng trong "Video đã tạo" và file `Chương 00001–00003.mp4` trên đĩa.
- [ ] **Step 2: Chạy** `npm run build:app && npm run build:e2e-tools && xvfb-run -a npm run test:e2e:flows`. Mong đợi: mọi flow xanh, kể cả `video`.
- [ ] **Step 3: Cập nhật tài liệu** như danh sách Files.
- [ ] **Step 4: Kiểm toàn bộ** `N2A_OUT_DIR=$(mktemp -d -p .) npm run check`. Mong đợi: xanh.
- [ ] **Step 5: Commit** `test(e2e): flow tạo video; tài liệu 7a`.
