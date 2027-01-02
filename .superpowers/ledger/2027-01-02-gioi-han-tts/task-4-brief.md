### Task 4: Worker

**Files:**
- Modify: `src/core/library/worker.ts` (`QueueEvent`, `RunOptions`, `runQueue`, lời gọi `convert`), `src/main/oplog.ts` (`eventLogEntry`)
- Test: `src/core/library/tts-limit.test.ts` (mới), `src/main/oplog.test.ts`

**Interfaces:**
- Consumes: `readTtsLimit` (Task 1), `TtsGate`, `ttsHistoryFile` (Task 2), `concurrency`, `beforeCall` (Task 3).
- Produces:
  ```ts
  // QueueEvent: until null = no longer waiting
  | { event: "limit-wait"; jobId: number; chapterId: number; provider: string; until: number | null }
  // RunOptions
  limitFor?: (providerId: string) => TtsLimit; // mặc định: readTtsLimit(id), đọc lại mỗi lần gọi
  gate?: TtsGate;                              // test; mặc định: cổng mới trên ttsHistoryFile()
  ```

- [ ] **Step 1: Viết test hỏng** trong `tts-limit.test.ts`, dùng `makeLibrary`, `run`, `FakeProvider` với `maxChunkChars: 200` và chương dài (`LONG` như `jobs.test.ts`).
  - "parallel is the provider's": `limitFor` trả `parallel: 4`, `delayMs: 30`; số lượt chạy cùng lúc cao nhất là 4. Với mặc định là 2.
  - "the limit is the one of the chapter's provider": hai truyện với hai provider qua `providerFor`; `limitFor` nhận đúng hai id đó.
  - "waiting is not a failure": `gate` giả mà `wait` gọi `onWait(Date.now() + 60_000)`, chờ 50 ms rồi `onWait(null)`; mọi chương `done`, `summary.paused` là false, sự kiện `limit-wait` có `until` là số rồi `null`, kèm `provider: "edge"`.
  - "pause while waiting": cổng thật với `perHour: 1`, `pollMs: 50`; khi nhận `limit-wait` thì gọi `c.lib.pauseQueue()`; `runQueue` kết thúc dưới 2 giây, `job_items` là `cho`, job là `tam-dung`, `summary.pauseReason` là `"tay"`.
  - "a limit change does not touch the cache or the state": tạo audio xong, chạy với `limitFor` khác; chương vẫn `co-audio`; tạo lại chương thì provider không bị gọi thêm (cache còn nguyên).
  - "the history is written when the run ends": dùng cổng mặc định; sau `run`, `tts-history.json` trong `N2A_CONFIG_DIR` có số lượt của `edge` bằng `provider.calls.length`. Xoá file này ở `beforeEach`.
  - `oplog.test.ts`: `eventLogEntry` của `limit-wait` trả `null`.
- [ ] **Step 2:** `npx vitest run src/core/library/tts-limit.test.ts src/main/oplog.test.ts`. Mong đợi: FAIL.
- [ ] **Step 3: Cài đặt.** Một cổng cho cả lần `runQueue`. Truyền `concurrency: () => limitFor(eff.provider).parallel` và `beforeCall` **trước** `...o.convert`, để test cũ vẫn ghi đè được. Khoá theo `eff.provider`, không theo `provider.name`. `flush()` trong `finally` của `runQueue`.
- [ ] **Step 4:** Chạy song song: `npx vitest run src/core/library/tts-limit.test.ts src/core/library/jobs.test.ts`, `npx vitest run src/main/oplog.test.ts src/main/tray-model.test.ts src/main/queue-notify.test.ts`, `npm run typecheck`. Mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(worker): hàng chờ tuân theo giới hạn của provider`.

