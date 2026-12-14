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

