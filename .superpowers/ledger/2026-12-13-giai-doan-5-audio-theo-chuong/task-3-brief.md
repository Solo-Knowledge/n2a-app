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

