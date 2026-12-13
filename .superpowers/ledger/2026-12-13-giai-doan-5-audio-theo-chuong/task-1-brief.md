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

