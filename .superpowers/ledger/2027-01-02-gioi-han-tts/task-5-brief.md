### Task 5: Lệnh của app

**Files:**
- Modify: `src/shared/ipc.ts`, `src/main/controller.ts` (`startWorker`, `READS`), `src/main/api.ts` (`ttsId`, `queueStatus`, cạnh `savePauses`)
- Test: `src/main/controller.test.ts`

**Interfaces:**
- Consumes: Task 1, sự kiện `limit-wait` (Task 4).
- Produces:
  ```ts
  // shared/ipc.ts
  export type TtsLimitView = { provider: string; limit: TtsLimit; isDefault: boolean; maxParallel: number };
  // api
  ttsLimits(): TtsLimitView[];                       // Edge và mọi provider custom kind "tts"; nằm trong READS
  setTtsLimit(id: string, patch: TtsLimitPatch): null;
  resetTtsLimit(id: string): null;
  queueStatus(): { ...như cũ; limitWait: { provider: string; until: number } | null };
  ```

- [ ] **Step 1: Viết test hỏng.**
  - `ttsLimits` ban đầu có Edge: `{ provider: "edge", limit: D, isDefault: true, maxParallel: 8 }`; thêm một provider `tts` thì có thêm mục với `maxParallel: 32`; provider `image` và `text` không có mặt. Gọi nó không phát `changed`.
  - `setTtsLimit("edge", { parallel: 4, perMinute: 40 })` rồi `ttsLimits` thấy đúng, `isDefault: false`, có phát `changed`; `resetTtsLimit("edge")` đưa về mặc định.
  - Từ chối: id lạ và provider `image` với "Chỉ provider đọc giọng mới có giới hạn tốc độ."; patch `"x"`, `{ la: 1 }`, `{ parallel: null }`, `{ perMinute: "5" }` với "Giới hạn không hợp lệ."; `{ parallel: 9 }` với "Số đoạn cùng lúc phải là số nguyên từ 1 đến 8.".
  - `queueStatus().limitWait`: `launchWorker` giả phát `limit-wait` có `until`, `queueStatus` trả `{ provider: "edge", until }`; phát `until: null` thì về `null`; worker thoát lúc đang chờ cũng về `null`.
- [ ] **Step 2:** `npx vitest run src/main/controller.test.ts -t "ttsLimit|limitWait"`. Đặt tên test chứa các từ đó. Mong đợi: FAIL.
- [ ] **Step 3: Cài đặt.** `Controller` giữ `limitWait`, đặt từ sự kiện của worker trong `startWorker` trước khi `emit`, xoá ở `chapter-done`, `chapter-failed`, `queue-paused`, `stopped` và khi worker thoát. `ttsId` nhận thông báo lỗi làm tham số; thông báo của `pauses` không đổi.
- [ ] **Step 4:** Chạy song song `npx vitest run src/main/controller.test.ts` và `npm run typecheck`. Mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(app): lệnh đọc, lưu giới hạn TTS và trạng thái chờ`.

