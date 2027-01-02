### Task 3: `limiter` và pipeline

**Files:**
- Modify: `src/core/limiter.ts`, `src/core/pipeline.ts:80` (`ConvertOptions`), `:171`, `:200-212` (vòng thử lại)
- Test: `src/core/limiter.test.ts`, `src/core/pipeline.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export function limiter(n: number | (() => number)): <T>(fn: () => Promise<T>) => Promise<T>;
  // ConvertOptions
  concurrency?: number | (() => number); // mặc định vẫn là 2
  /** Awaited before EVERY provider call, retries included (after the backoff). A rejection other than an abort stops the run. */
  beforeCall?: (signal: AbortSignal) => Promise<void>;
  ```

- [ ] **Step 1: Viết test hỏng.**
  - `limiter.test.ts`, "a raised size lets more in when a task ends": `let n = 1`; đưa 4 việc, mỗi việc chờ một `Promise` mở bằng tay; đổi `n = 3`, kết thúc việc đầu, mong đợi đúng 3 việc đang chạy.
  - `limiter.test.ts`, "a lowered size lets the running ones end and starts no new one": `n = 3`, 5 việc; đổi `n = 1`; kết thúc hai việc thì còn 1 việc đang chạy và chưa việc mới nào bắt đầu; kết thúc việc thứ ba thì việc thứ tư bắt đầu.
  - `limiter.test.ts`, "a size below 1 counts as 1": `limiter(() => 0)` vẫn chạy xong 2 việc.
  - `pipeline.test.ts`, "beforeCall runs before every call, retries included, after the backoff": provider lỗi tạm thời một lần ở `PHRASE`; `beforeCall` đếm số lần và ghi vào nhật ký chung với `sleep`; mong đợi số lần bằng `p.calls.length`, và với đoạn lỗi thứ tự là `sleep` rồi `beforeCall`.
  - `pipeline.test.ts`, "cached chunks do not ask": chạy với `keepWork: true`, chạy lại, `beforeCall` được gọi 0 lần ở lần hai.
  - `pipeline.test.ts`, "abort while beforeCall waits": `beforeCall` huỷ rồi ném `signal.reason`; `run` ném `AbortError`, provider không được gọi, `onChunkResult` không được gọi.
- [ ] **Step 2:** `npx vitest run src/core/limiter.test.ts src/core/pipeline.test.ts`. Mong đợi: các test mới FAIL.
- [ ] **Step 3: Cài đặt.** `limiter`: khi một việc xong thì `active--`, rồi cho người chờ vào đến khi đủ `Math.max(1, size())`, tăng `active` ngay lúc đánh thức để không ai chen qua. `pipeline`: gọi `beforeCall` ngay sau `signal?.throwIfAborted()` và trước khối `try` của `synthesize`.
- [ ] **Step 4:** Chạy lại Step 2 và `npm run typecheck`, song song. Mong đợi: PASS, gồm cả các test `limiter` cũ không sửa.
- [ ] **Step 5:** Commit `feat(pipeline): số đoạn cùng lúc đổi được khi đang chạy, beforeCall trước mỗi lượt`.

