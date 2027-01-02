### Task 2: Cổng `TtsGate`

**Files:**
- Create: `src/core/providers/rate-gate.ts`
- Test: `src/core/providers/rate-gate.test.ts`

**Interfaces:**
- Consumes: `TtsLimit` (Task 1); `nextCallAt(limit, calls, now)` từ `core/sources/limits.ts`, luôn gọi với `retry` = false.
- Produces:
  ```ts
  export const ttsHistoryFile: (env?: Env) => string; // join(configDir(env), "tts-history.json")
  export class TtsGate {
    constructor(o: {
      limitOf: (providerId: string) => TtsLimit;
      file?: string | null;         // null hoặc thiếu = chỉ trong bộ nhớ
      now?: () => number;
      sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
      saveDelayMs?: number;         // 1000
    });
    /** Resolves when one call may start now; the call is already recorded. Rejects when `signal` aborts. */
    wait(providerId: string, signal?: AbortSignal, onWait?: (until: number | null) => void): Promise<void>;
    flush(): Promise<void>;         // ghi nốt phần chưa ghi
  }
  ```
- Dạng file: `{ "v": 1, "calls": { "<providerId>": [<epoch ms>, ...] } }`.

Quy tắc của `wait`, theo từng provider:
1. Xếp hàng theo thứ tự đến; chỉ người đầu hàng tính giờ.
2. Lặp: `limitOf(id)`, rồi `at = nextCallAt(...)`. Nếu `at <= now` thì ghi `now` vào lịch sử **trước khi** trả lượt cho người sau, không có `await` ở giữa. Nếu chưa thì ngủ `Math.min(at - now, 1000)` rồi tính lại.
3. Khi `at - now > 1000` thì gọi `onWait(at)`, và gọi lại chỉ khi `at` đổi. Đã gọi `onWait` rồi mà được đi hoặc bị huỷ thì gọi `onWait(null)` đúng một lần.
4. Bị huỷ lúc đang xếp hàng hay đang ngủ thì ném lỗi, không ghi lượt, và người sau được tính ngay.
5. Lượt cũ hơn 60 phút bị bỏ khi ghi lượt mới và khi nạp file.

- [ ] **Step 1: Viết test hỏng** với đồng hồ giả: `sleep(ms)` cộng `ms` vào `now` rồi trả về ngay, và từ chối nếu `signal` đã huỷ. Helper `gate(limit, o?)` tạo cổng với `{ ...DEFAULT_TTS_LIMIT, ...limit }` và `starts(n)` trả về thời điểm của `n` lượt gọi bằng `Promise.all`.

```ts
test("no limit: every call starts at once", async () => expect(await starts(5)).toEqual([0, 0, 0, 0, 0]));
test("perSecond spreads the calls", async () => /* perSecond: 5 */ expect(await starts(4)).toEqual([0, 200, 400, 600]));
test("perMinute is a sliding window", async () => /* perMinute: 2 */ expect(await starts(5)).toEqual([0, 0, 60_000, 60_000, 120_000]));
test("with several boxes the longest wait wins", async () => /* perSecond: 1, perMinute: 2 */ expect(await starts(3)).toEqual([0, 1000, 60_000]));
```

  Các test còn lại, mỗi dòng một test:
  - `perHour: 1`: lượt thứ hai đi đúng lúc 3.600.000.
  - Hai provider: `limitOf` trả `perMinute: 1` cho `"a"` và không giới hạn cho `"b"`; đang có lượt `"a"` chờ thì `wait("b")` vẫn đi ngay.
  - Nới giới hạn khi đang chờ: `perHour: 1`, sau lần ngủ đầu tiên đổi thành `null`; lượt thứ hai đi trước mốc 2.000 ms.
  - Huỷ người đầu hàng: ba lượt với `perMinute: 1`, huỷ lượt thứ hai khi đang chờ; lượt thứ hai ném lỗi, lượt thứ ba đi lúc 60.000, lịch sử chỉ có hai lượt.
  - `signal` đã huỷ từ trước: ném lỗi, không ghi lượt.
  - `onWait` với `perMinute: 1`: nhận đúng `[60_000, null]`; với `perSecond: 5` không được gọi.
  - Đồng hồ lùi: file có lượt ở `now + 10 phút`, `perMinute: 1`; lượt đầu đi ngay.
  - Nhớ qua lần chạy: cổng A `perMinute: 1` gọi một lượt rồi `flush()`; cổng B cùng file phải chờ tới 60.000.
  - File hỏng (`"{"`), sai dạng (`{"calls":{"edge":"x"}}`) hoặc thiếu: coi như chưa gọi lượt nào, không ném lỗi.
  - Thư mục không ghi được (đường dẫn cha là một file): `wait` và `flush` không ném lỗi.
  - Ghi bằng file tạm rồi `rename`: sau `flush()` thư mục không còn file `.tmp`.

- [ ] **Step 2:** `npx vitest run src/core/providers/rate-gate.test.ts`. Mong đợi: FAIL vì chưa có module.
- [ ] **Step 3: Cài đặt** theo năm quy tắc trên. Ghi file chậm lại `saveDelayMs`, mỗi lúc một lần ghi, hẹn giờ phải `unref()`; tham khảo `SourceHistory` trong `core/sources/history.ts`.
- [ ] **Step 4:** Chạy lại lệnh ở Step 2 và `npm run typecheck`, song song. Mong đợi: PASS, cả file dưới 2 giây (không có ngủ thật).
- [ ] **Step 5:** Commit `feat(tts): cổng giới hạn lượt gọi, nhớ 60 phút gần nhất`.

