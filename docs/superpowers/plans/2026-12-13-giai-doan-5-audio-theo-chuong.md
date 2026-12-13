# Giai đoạn 5: Audio theo chương — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mỗi chương ra `.mp3` + `.srt` thay cho `.mp4`; schema `library.db` gộp lại thành một bước (phiên bản 9) và thư viện cũ bị từ chối; bỏ nền video của truyện; tạo job audio theo khoảng chương (hai ô + shift+click).

**Architecture:** Pipeline TTS giữ nguyên tới PCM + `.srt`, bước cuối `encodeAudio` (libmp3lame) thay `encodeVideo`. Lõi `src/core/library` đổi `video_*` → `audio_*`, bỏ `bg_*`; `openDb` từ chối `user_version` 1–8 bằng `LibraryTooOld` trước khi ghi. Logic chọn chương theo khoảng nằm trong lõi (`createJob({ story, range })`), renderer chỉ hiển thị.

**Tech Stack:** TypeScript, Electron 45 (Node 24, `node:sqlite`), React, Vitest, `ffmpeg-static` 5.3.0, Playwright (e2e).

**Spec:** [docs/superpowers/specs/2026-12-13-giai-doan-5-audio-theo-chuong-design.md](../specs/2026-12-13-giai-doan-5-audio-theo-chuong-design.md)

## Global Constraints

- Thông số MP3: `-c:a libmp3lame -b:a 64k -ac 1 -ar 24000`, độ dài đặt bằng `-t` từ PCM, `-f mp3`.
- `BASE_VERSION = 9`; `SCHEMA_VERSION = BASE_VERSION + MIGRATIONS.length - 1`. Bước `i` của `MIGRATIONS` đưa `user_version` lên `BASE_VERSION + i`. Phần tử đầu (phiên bản 9) **được sửa tự do cho tới khi nhánh này merge**; sau đó quy tắc "không sửa migration cũ" áp dụng.
- `0 < user_version < 9` → `LibraryTooOld`, ném trước khi mở DB ở chế độ ghi; file không bị đổi. Thông báo: "Thư viện này được tạo bởi bản n2a cũ và không mở được bằng bản này. Hãy chọn hoặc tạo một thư mục thư viện mới."
- `ChapterState = "chua-co-audio" | "co-audio" | "lech" | "mat-file"`; `OutdatedReason = "noi-dung" | "giong-toc-do"`.
- Tên file: `out/<vị trí 5 số> - <tiêu đề>.mp3` + `.srt` (giữ `chapterFileName`); thứ tự 5 bước ghi của `publishPair` giữ nguyên.
- `audio_duration` lấy từ độ dài PCM.
- Nhãn UI: "Có audio", "Chưa có audio", "Mất file audio", "Lệch: …"; "Mở thư mục audio"; "Tạo audio chương chưa có"; "x/y có audio"; cache giọng: "Đã lưu giọng đọc · còn ~N giờ", "Đã lưu giọng đọc", "Giọng đọc lưu chưa đủ", "Cần tạo TTS mới".
- Không chuyển thư viện cũ, không đọc dữ liệu `video_*`, không xoá hay đổi tên file nào trong thư viện cũ.
- Mỗi task kết thúc bằng `npm run typecheck && npx vitest run` xanh (Linux); task cuối chạy `npm run check` và e2e.

## Review Focus

1. **Thư viện cũ đang có worker hoặc tiến trình khác giữ khoá ghi** khi app mở: `readVersion` (chỉ đọc, `busy_timeout`) vẫn phải trả về và từ chối, không treo, không ghi WAL. → Task 2, test `a pre-phase-5 library is refused before anything is written`.
2. **Đổi thứ tự chương khi `.mp3` đang được ghi/đổi tên dở** (`.tmp-<id>.mp3` còn sót): bước khôi phục của `syncNames` phải nhận `.mp3`, không còn tìm `.mp4`. → Task 3, test `a leftover .tmp-<id>.mp3 is put back on the next sync`.
3. **Khoảng chương nhập tay sai** (rỗng, 0, số thập phân, `from > to`, `to` lớn hơn số chương): lõi trả `InputError` có câu rõ; nút trên UI bị tắt. → Task 6 (lõi), Task 7 (`rangeJobPreview`).
4. **Shift+click sau khi xoá chương làm mốc**: shift+click hoạt động như click thường, không ném lỗi, không chọn sai dải. → Task 7, test `rangeToggle: a vanished anchor acts like a plain click`.
5. **Chương đổi giọng/tốc độ trong khi job khoảng đang chờ**: chương đã có audio đúng lúc tạo job nhưng lệch lúc chạy vẫn được chạy (job đã tạo thì chạy); `alreadyDone` chỉ tính lúc tạo. → Task 6, test `range job counts alreadyDone at creation time only`.

---

### Task 1: `encodeAudio`

**Files:**
- Modify: `src/core/media/ffmpeg.ts` (thêm `encodeAudio` cạnh `encodeVideo`; chưa xoá `encodeVideo`)
- Test: `src/core/media/ffmpeg.test.ts`

**Interfaces:**
- Produces: `encodeAudio(tools: FfmpegTools, o: { pcm: string; durationMs: number; output: string }, signal?: AbortSignal): Promise<void>` — ghi MP3 vào `o.output` (người gọi dùng tên `.part`).

- [ ] **Step 1: Write the failing test** `encodeAudio gives a mono 24 kHz CBR mp3 of the PCM length` trong `ffmpeg.test.ts`: dựng PCM như test `encodeVideo` hiện có (dòng ~150, `decodeToPcm`), gọi `encodeAudio`, rồi `ffprobe -show_streams -show_format -of json`:
  ```ts
  expect(stream.codec_name).toBe("mp3");
  expect(stream.channels).toBe(1);
  expect(Number(stream.sample_rate)).toBe(24000);
  expect(Math.abs(Number(fmt.bit_rate) - 64000)).toBeLessThan(2000);
  expect(Math.abs(Number(fmt.duration) - totalMs / 1000)).toBeLessThan(0.1);
  ```
- [ ] **Step 2:** Run `npx vitest run src/core/media/ffmpeg.test.ts -t encodeAudio` → FAIL (`encodeAudio` is not exported).
- [ ] **Step 3:** Implement `encodeAudio` theo Global Constraints, gọi qua `run("ffmpeg", …)` như `encodeVideo` (`-v error -y -f s16le -ar SAMPLE_RATE -ac 1 -i <pcm> -c:a libmp3lame -b:a 64k -ac 1 -ar 24000 -t <s> -f mp3 <output>`).
- [ ] **Step 4:** Run lại Step 2 → PASS.
- [ ] **Step 5:** Commit `feat(media): encodeAudio ghi mp3 mono 24 kHz CBR 64k`.

### Task 2: Schema gộp phiên bản 9 và `LibraryTooOld`

Schema giữ **các cột hiện hành** (còn `video_*`, `bg_*`) để lõi chạy nguyên; Task 3 và 4 sửa phần tử này.

**Files:**
- Modify: `src/core/library/store.ts` (`MIGRATIONS` 1 phần tử, `BASE_VERSION`, `SCHEMA_VERSION`, `migrate`, `openDb`)
- Modify: `src/core/library/errors.ts` (`LibraryTooOld`), `src/core/library/index.ts` (export)
- Modify: `src/core/library/library.ts` (xoá `takeNotice`), `src/main/api.ts` (xoá `takeNotice`), `src/renderer/src/App.tsx:46`, `src/renderer/src/api.ts`, `src/shared/ipc.ts` (`AppState` thêm `{ kind: "too-old"; path: string }`), `src/main/controller.ts:142,178`, `src/renderer/src/Setup.tsx`
- Test: `src/core/library/open.test.ts` (viết lại), `src/core/library/library.test.ts:670-700` (xoá test migrate sang edge), `src/core/library/multiprocess.test.ts:73-87`, `src/main/controller.test.ts:~298`

**Interfaces:**
- Produces: `BASE_VERSION` (9), `SCHEMA_VERSION`, `class LibraryTooOld extends Error { code = "LibraryTooOld" }`, `AppState` có `"too-old"`.

- [ ] **Step 1: Write the failing tests** trong `open.test.ts` (xoá mọi test chuyển dữ liệu cũ: listen_positions, description, azure/google/openai + notice, work columns, work_cache_key — dòng 42–204):
  - `a new library is created at schema 9 without listen_positions or settings.notice`: `user_version === 9 === SCHEMA_VERSION`; `sqlite_master` không có `listen_positions`; `PRAGMA table_info(settings)` không có `notice`.
  - `a pre-phase-5 library is refused before anything is written` — `test.each([1, 5, 8])`: tạo `library.db` bằng `new DatabaseSync`, `PRAGMA user_version = v`, một bảng `stories` rỗng, đóng; giữ thêm một kết nối khác mở `BEGIN IMMEDIATE` (Review Focus 1); đọc bytes; `expect(() => openLibrary(root)).toThrow(LibraryTooOld)` và `initLibrary` rejects `LibraryTooOld`; bytes giống hệt, không có file `library.db-wal` mới.
  - `a database from a newer n2a is refused and left untouched` giữ nguyên (đã dùng `SCHEMA_VERSION + 1`).
  - `migrate skips steps another process already applied (CB-04)`: `migrate(db, 0)` rồi `migrate(db, SCHEMA_VERSION)` không ném, `user_version === SCHEMA_VERSION`.
- [ ] **Step 2:** Run `npx vitest run src/core/library/open.test.ts` → FAIL (`LibraryTooOld` chưa có, version 8 ≠ 9).
- [ ] **Step 3:** Implement: một phần tử `MIGRATIONS` = `CREATE TABLE` của schema hiện hành sau 8 bước (settings có `provider NOT NULL DEFAULT 'edge'`, `work_keep_hours NOT NULL DEFAULT 48`, không `notice`; stories có `provider`, `description`; chapters có `work_*` 7 cột), không `listen_positions`. `migrate(db, known)`: `for (let v = Math.max(known, BASE_VERSION - 1); v < SCHEMA_VERSION; v++)` áp `MIGRATIONS[v - (BASE_VERSION - 1)]`, đặt `user_version = v + 1`; `known === 0` bắt đầu ở bước 9. `openDb`: `const v = readVersion(path); if (v > SCHEMA_VERSION) throw new LibraryTooNew(); if (v > 0 && v < BASE_VERSION) throw new LibraryTooOld();`.
- [ ] **Step 4:** Controller: `e instanceof LibraryTooOld ? { kind: "too-old", path }`; dòng 178 thêm `"too-old"` vào danh sách thử lại. Setup: khối `too-old` với `<h2>` là câu thông báo ở Global Constraints và `<p>{state.path}</p>`; nút "Chọn thư viện khác". Test `controller.test.ts`: `a pre-phase-5 library gives appState too-old` (tạo DB `user_version = 8`, `appState().kind === "too-old"`).
- [ ] **Step 5:** Xoá `takeNotice` (lõi, main, renderer) và test của nó; sửa `multiprocess.test.ts` dòng 81: `SCHEMA_VERSION - 1` (= 8) giờ là thư viện cũ và bị từ chối, nên test CB-04 dùng DB rỗng (`user_version = 0`) để hai tiến trình cùng migrate lên 9.
- [ ] **Step 6:** Run `npm run typecheck && npx vitest run` → PASS.
- [ ] **Step 7:** Commit `feat(library): gộp schema thành phiên bản 9, từ chối thư viện cũ (LibraryTooOld)`.

### Task 3: Audio của chương thay video (lõi, worker, pipeline)

**Files:**
- Modify: `src/core/library/store.ts` (bước 9: `video_*` → `audio_file, audio_text_hash, audio_provider, audio_voice, audio_rate, audio_duration, audio_at`; bỏ `video_bg_hash`)
- Modify: `src/core/pipeline.ts` (bỏ `image`, gọi `encodeAudio`), `src/core/output-files.ts` (`publishPair(output, srt, encode, onStep)` dùng phần mở rộng của `output`; `partMp4Path` → `partMainPath`), `src/core/media/ffmpeg.ts` (xoá `encodeVideo`, `VIDEO_WIDTH/HEIGHT`, `MAX_GIF_FPS`, `BACKGROUND`; giữ `probeImage`, `ImageInfo`, `isWebp`, `webpToPng` — `library.ts` dùng cho thumbnail)
- Modify: `src/core/library/library.ts` (`ChapterState`, `OutdatedReason`, `ChapterStatus.videoFile` → `audioFile`, `outdatedReasons` bỏ `"nen"` và `?? "edge"`, mọi `video_file` → `audio_file`, `.mp4` → `.mp3` trong `chapterStatus`, `syncNames`, `removeOutFiles`, regex `pending_deletes` `(mp3|srt)`, `createJob({missing})`, `withVideo` → `withAudio`, `deletedVideo(s)` → `deletedAudio(s)`, `videoCount` → `audioCount`)
- Modify: `src/core/library/worker.ts` (bỏ `bgPath`/`probeImage`; file tạm `audio.mp3`/`audio.srt`; `publish` ghi `audio_*`; `chapter-done.file` = `<tên>.mp3`)
- Modify (đổi tên cơ học cho typecheck): `src/main/api.ts`, `src/main/tray-model.ts`, `src/shared/ipc.ts`, `src/renderer/src/*.tsx`, `src/renderer/src/view.ts` (`co-video` → `co-audio`, `REASON` bỏ `nen`)
- Test: `src/core/media/ffmpeg.test.ts` (xoá test `encodeVideo`; danh sách encoder dòng 53 còn `["libmp3lame", "aac"]`), `src/core/pipeline.test.ts`, `src/core/pipeline.subtitles.test.ts`, `src/core/library/*.test.ts`, `src/main/*.test.ts`, `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: `encodeAudio` (Task 1).
- Produces: `ChapterStatus { …; audioFile: string | null; durationS: number | null }`; `ChapterState`/`OutdatedReason` theo Global Constraints; `ConvertOptions` không còn `image`; `QueueEvent` `chapter-done.file` đuôi `.mp3`; cột `chapters.audio_*`.

- [ ] **Step 1: Write the failing tests**
  - `pipeline.test.ts`: test convert chính đổi đầu ra `out.mp3`; kiểm `codec_name === "mp3"` và `.srt` cạnh nó; `publishPair` lỗi ở bước 2–5 không để lại `.part.mp3`/`.part.srt`.
  - `library.test.ts`: `a rendered chapter is co-audio with out/00001 - <title>.mp3 and .srt` (dùng `run()` của `test-helpers.ts`); `changing voice or rate gives lech giong-toc-do, editing text gives noi-dung, and there is no nen reason`.
  - `library.test.ts` (Review Focus 2): `a leftover .tmp-<id>.mp3 is put back on the next sync` — sau khi render, đổi tên tay `out/<name>.mp3` → `out/.tmp-<id>.mp3`, gọi `syncNames`, file về chỗ cũ, không cảnh báo.
  - `jobs.test.ts`: `createJob missing picks chua-co-audio and mat-file (.mp3 deleted)`.
- [ ] **Step 2:** Run `npx vitest run src/core` → FAIL (còn `.mp4`, `video_file`).
- [ ] **Step 3:** Implement theo Files. `outdatedReasons(ch, story)`: `text_hash !== audio_text_hash` → `noi-dung`; provider/voice/rate khác `audio_*` → `giong-toc-do`.
- [ ] **Step 4:** Sửa test và renderer cho tên mới (cơ học); `rg -n "video_|encodeVideo|co-video|chua-co-video|\"nen\"|videoFile|withVideo" src` chỉ còn `bg_*` và `background` (Task 4).
- [ ] **Step 5:** Run `npm run typecheck && npx vitest run` → PASS.
- [ ] **Step 6:** Commit `feat: mỗi chương ra .mp3 + .srt (audio_* thay video_*), bỏ lý do lệch nền`.

### Task 4: Bỏ nền video của truyện

**Files:**
- Modify: `src/core/library/store.ts` (bước 9 bỏ `bg_file`, `bg_hash`, `bg_from_thumbnail`)
- Modify: `src/core/library/library.ts` (`addStory`, `setStory`, `previewStory`, `getStory`: bỏ `background`, `backgroundFromThumbnail` và file `background.*`; `previewStory(slug, { provider?, voice?, rate? })`)
- Modify: `src/main/api.ts` (xoá `storyBackground`; `addStory`/`setStory`/`previewStory` bỏ trường nền), `src/shared/ipc.ts`, `src/renderer/src/api.ts`
- Modify: `src/renderer/src/StoryDialog.tsx` (bỏ ô nền, ô "dùng thumbnail làm nền", xem trước, `bgHint`), `src/renderer/src/view.ts` (xoá `backgroundShown`, `bgFromThumbSend`, `bgHint`; `storyFormDirty`, `storyPatch`, `previewArgs`, `lagReasons` bỏ `bg`/`background`)
- Modify: `docs/superpowers/specs/2026-12-04-sua-truyen-preview-va-nen-design.md` (một dòng đầu file: phần nền đã bỏ ở giai đoạn 5)
- Test: `src/core/library/library.test.ts`, `src/main/controller.test.ts`, `src/renderer/src/view.test.ts` (xoá test dòng 232–248, 258–277, 350–400 phần nền)

**Interfaces:**
- Produces: `addStory(p: { name; slug?; sourceUrl?; description?; thumbnail?; provider?; voice?; rate? })`, `setStory(slug, { …không còn background… })`, `previewStory(slug, { provider?, voice?, rate? }): { affectedChapters: number }`; `StoryInfo` không còn `background`, `backgroundFromThumbnail`.

- [ ] **Step 1: Write the failing test** `library.test.ts`: `a new story folder has a thumbnail and no background file` (`readdir(storyDir)` không có tên bắt đầu `background`); `previewStory counts only voice/rate changes`.
- [ ] **Step 2:** Run `npx vitest run src/core/library/library.test.ts` → FAIL.
- [ ] **Step 3:** Implement theo Files.
- [ ] **Step 4:** Run `rg -n "bg_|background|Background|bgHint|bgFromThumb" src` → không kết quả (trừ CSS `background:` trong `styles.css` và chữ không liên quan, kiểm từng dòng).
- [ ] **Step 5:** Run `npm run typecheck && npx vitest run` → PASS.
- [ ] **Step 6:** Commit `feat: bỏ nền video của truyện khỏi lõi, IPC và popup sửa truyện`.

### Task 5: Đổi tên "giọng đọc đã lưu"

**Files:**
- Modify: `src/core/library/library.ts` (`AudioState` → `VoiceCacheState`, `ChapterStatus.audio` → `voiceCache`, `audioExpiresAt` → `voiceCacheExpiresAt`, `audioOf` → `voiceCacheOf`, `noteAudioReady` → `noteVoiceReady`), `src/core/pipeline.ts` (`onAudioReady` → `onVoiceReady`), `src/core/library/worker.ts:263`
- Modify: `src/renderer/src/view.ts` (`audioBadge` → `voiceCacheBadge`, `videoBadge` → `chapterBadge`; nhãn theo Global Constraints), `src/renderer/src/StoryScreen.tsx`, `src/shared/ipc.ts`
- Test: `src/renderer/src/view.test.ts` (`voiceCacheBadge`, `chapterBadge`), các test lõi dùng `.audio`

**Interfaces:**
- Produces: `ChapterStatus.voiceCache: "dang-xu-ly" | "san-sang" | "mot-phan" | "can-tao"`, `ChapterStatus.voiceCacheExpiresAt: number | null`; `chapterBadge(c)`, `voiceCacheBadge(c, now)`.

- [ ] **Step 1: Write the failing test** `view.test.ts`:
  ```ts
  expect(voiceCacheBadge({ voiceCache: "san-sang", voiceCacheExpiresAt: null }, 0).text).toBe("Đã lưu giọng đọc");
  expect(voiceCacheBadge({ voiceCache: "san-sang", voiceCacheExpiresAt: 5 * 3_600_000 }, 0).text).toBe("Đã lưu giọng đọc · còn ~5 giờ");
  expect(voiceCacheBadge({ voiceCache: "mot-phan", voiceCacheExpiresAt: 1 }, 0).text).toBe("Giọng đọc lưu chưa đủ");
  expect(chapterBadge({ state: "co-audio", reasons: [], notes: [] }).text).toBe("Có audio");
  expect(chapterBadge({ state: "chua-co-audio", reasons: [], notes: [] }).text).toBe("Chưa có audio");
  expect(chapterBadge({ state: "mat-file", reasons: [], notes: [] }).text).toBe("Mất file audio");
  ```
- [ ] **Step 2:** Run `npx vitest run src/renderer/src/view.test.ts` → FAIL.
- [ ] **Step 3:** Implement đổi tên theo Files.
- [ ] **Step 4:** Run `npm run typecheck && npx vitest run` → PASS; `rg -n "audioBadge|audioExpiresAt|noteAudioReady|onAudioReady|Có âm thanh|Âm thanh chưa đủ" src` → không kết quả.
- [ ] **Step 5:** Commit `refactor: "giọng đọc đã lưu" tách tên khỏi audio của chương`.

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

### Task 7: UI màn hình truyện: khoảng chương, shift+click, nhãn

**Files:**
- Modify: `src/renderer/src/view.ts` (thêm `rangeToggle`, `rangeJobPreview`), `src/renderer/src/StoryScreen.tsx`, `src/renderer/src/LibraryScreen.tsx`, `src/main/tray-model.ts` (nếu có chữ "video"), các hộp xác nhận xoá
- Test: `src/renderer/src/view.test.ts`, `src/main/tray-model.test.ts`

**Interfaces:**
- Consumes: `api.createRangeJob` (Task 6), `chapterBadge` (Task 5).
- Produces:
  - `rangeToggle(selected: Set<number>, order: number[], anchor: number | null, clicked: number): Set<number>` — `order` là id theo thứ tự hiện; `anchor` là id.
  - `rangeJobPreview(chapters: { position: number; state: string }[], from: string, to: string): { ok: false } | { ok: true; todo: number; done: number }`.

- [ ] **Step 1: Write the failing tests** `view.test.ts`:
  - `rangeToggle selects the run from anchor to clicked when clicked becomes selected`: `rangeToggle(new Set([2]), [1,2,3,4,5], 2, 5)` → `{2,3,4,5}`.
  - `rangeToggle clears the run when clicked becomes unselected`: `rangeToggle(new Set([1,2,3,4]), [1,2,3,4], 1, 4)` → `new Set()` (trạng thái đích là trạng thái của `clicked` **sau** cú click: đang chọn → bỏ chọn cả dải).
  - `rangeToggle works upward` (anchor 4, clicked 2).
  - `rangeToggle: a vanished anchor acts like a plain click` (Review Focus 4): anchor 9 không có trong `order` → chỉ bật/tắt `clicked`.
  - `rangeJobPreview`: `("2","5")` trên 5 chương có chương 3 `co-audio` → `{ ok: true, todo: 3, done: 1 }`; `("", "5")`, `("0","2")`, `("3","2")`, `("1","6")`, `("1.5","2")` → `{ ok: false }` (Review Focus 3).
- [ ] **Step 2:** Run `npx vitest run src/renderer/src/view.test.ts` → FAIL.
- [ ] **Step 3:** Implement hai hàm thuần.
- [ ] **Step 4:** `StoryScreen.tsx`: state `anchor: number | null` (id); `onClick` của checkbox đọc `e.shiftKey` → `rangeToggle`, ngược lại bật/tắt và đặt `anchor`. Thanh công cụ theo sketch của spec mục 3.5: "Tạo audio chương chưa có", hai `<input type="number" min={1} max={n}>` với nhãn "Từ chương"/"đến", nút `Tạo audio (${todo} chương)` + ` (bỏ qua ${done} đã có)` khi `done > 0`, tắt khi `!ok || todo === 0`; sau khi tạo, `notify` nói số chương vào job, `alreadyDone`, `skipped.length`. Nhãn: "Mở thư mục audio", "x/y có audio". `LibraryScreen`, `tray-model`, hộp xác nhận xoá: "video" → "audio".
- [ ] **Step 5:** Run `rg -n -i "video" src/renderer src/main src/shared --glob '!*.test.ts'` → không còn chữ nào nói về đầu ra của chương (kiểm từng dòng; `src/main/index.ts:30` đổi thành "Chuyển truyện chữ tiếng Việt thành audio.").
- [ ] **Step 6:** Run `npm run typecheck && npx vitest run` → PASS.
- [ ] **Step 7:** Commit `feat(ui): tạo audio theo khoảng chương, shift+click chọn dải, nhãn audio`.

### Task 8: E2e, smoke, tài liệu, ROADMAP

**Files:**
- Modify: `scripts/smoke.mjs`, `scripts/e2e/app.mjs`, `scripts/e2e/packaged.mjs`, `scripts/e2e/installer-windows.mjs`, `scripts/e2e/flows/cache.mjs`, `scripts/e2e/flows/story-dialog.mjs` (bỏ bước nền), `scripts/e2e/lib/lib-tools.ts`
- Create: `scripts/e2e/flows/range-job.mjs` (đăng ký trong `flows/run-all.mjs`)
- Modify: `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md` (schema 9, `BASE_VERSION`, `LibraryTooOld`, `encodeAudio`; bảng phụ thuộc ffmpeg bỏ `libx264`), `README.md`, `AGENTS.md`, `docs/ROADMAP.md` (giai đoạn 5 `[x]` kèm ngày, dòng "Spec / plan" gắn link spec và plan này, bảng "Đang ở đâu" → giai đoạn 6)

- [ ] **Step 1:** Flow `range-job.mjs`: thêm 4 chương qua `lib-tools`, render chương 2 trước, mở màn hình truyện, nhập 1 và 4, nút hiện "Tạo audio (3 chương) (bỏ qua 1 đã có)", bấm, chờ cả 4 chương "Có audio"; rồi click ô chương 1, shift+click ô chương 3 → nút "Tạo job từ chương đã chọn (3)".
- [ ] **Step 2:** Đổi `co-video` → `co-audio`, `.mp4` → `.mp3` trong các script còn lại; `installer-windows.mjs` dòng in kết quả ghi `co-audio` và kiểm file `.mp3` + `.srt` trong `out\`.
- [ ] **Step 3:** Run `N2A_OUT_DIR=$(mktemp -d) npm run check` → PASS.
- [ ] **Step 4:** Run `export N2A_OUT_DIR=dist-e2e && npm run build:app && npm run build:e2e-tools && xvfb-run -a npm run test:e2e:app && xvfb-run -a npm run test:e2e:flows`, rồi `unset N2A_OUT_DIR && npm run build:app && npm run build:e2e-tools && xvfb-run -a npm run test:e2e:packaged` → OK, có dòng `ok` của flow khoảng chương.
- [ ] **Step 5:** Sửa tài liệu theo Files; run `rg -n "video_|bg_hash|bg_file|backgroundFromThumbnail|encodeVideo|co-video|chua-co-video" src scripts` → không kết quả (điều kiện 8 của spec); `npx vitest run src/boundaries` → PASS.
- [ ] **Step 6:** Commit `test(e2e)+docs: audio theo chương, flow khoảng chương; ROADMAP đánh dấu giai đoạn 5`.
- [ ] **Step 7:** Đối chiếu điều kiện hoàn thành 1–8 của spec (mục 5). Điều kiện 1 (CI Windows, `Installer`) kiểm sau khi push lên PR.
