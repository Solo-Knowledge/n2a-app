# Giới hạn tốc độ provider TTS Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mỗi provider TTS có bốn ô chỉnh được trong Cài đặt (đoạn cùng lúc, lượt/giây, lượt/phút, lượt/giờ) và hàng chờ tuân theo chúng.

**Architecture:** Hằng số và kiểu nằm trong một file thuần để giao diện dùng chung; phần đọc/ghi `config.json` tách riêng. `TtsGate` sống trong tiến trình worker, giữ lịch sử lượt gọi và cho từng lượt đi; `limiter` nhận số lượt cùng lúc thay đổi được. Pipeline chỉ biết hai tuỳ chọn chung (`concurrency`, `beforeCall`), worker nối chúng theo provider của chương.

**Tech Stack:** TypeScript, Node 24, Electron, React, vitest, playwright-core.

**Spec:** `docs/superpowers/specs/2027-01-02-gioi-han-tts-design.md`

## Global Constraints

- Mặc định: `parallel` 2, ba ô còn lại `null`. Chưa chỉnh gì thì hành vi giống hệt hiện nay.
- Khoảng cho phép: `parallel` Edge 1–8, provider khác 1–32; `perSecond` 1–100; `perMinute` 1–6.000; `perHour` 1–360.000. Chỉ nhận số nguyên.
- Thử lại là một lượt và phải theo đủ cả ba ô. Khoảng chờ 1, 2, 4 giây của BR-03 không đổi.
- Chờ giới hạn không phải lỗi, không tính vào số lần thử, bộ đếm `EDGE_LIMIT` hay hạn 60 giây của `EdgeProvider`.
- Giới hạn không vào `cacheIdentity`, `cacheTag`, tên file cache hay `reasonsFor`. Không đổi schema thư viện. Không thêm dependency.
- Không sửa hành vi nguồn truyện: `core/sources/limits.ts` chỉ được import, không sửa.
- `renderer` chỉ được import file thuần (`core/providers/limits.ts`), không import file dùng `user-config`.
- Nghe thử giọng và kiểm tra kết nối không đi qua cổng.
- Chữ trên giao diện và thông báo lỗi bằng tiếng Việt, đúng nguyên văn trong kế hoạch; chú thích code bằng tiếng Anh như phần còn lại.

## Review Focus

- Đồng hồ máy bị chỉnh lùi: lịch sử có lượt ở tương lai không được làm hàng chờ đứng (Task 2).
- Đoạn đang chờ đầu hàng bị huỷ: đoạn sau vẫn được đi, không kẹt (Task 2).
- Chờ rất lâu (ô giờ) rồi người dùng tạm dừng hoặc bỏ giới hạn: phản ứng trong khoảng 1 giây (Task 2, Task 4).
- Hai truyện dùng hai provider: giới hạn của provider này không hãm provider kia (Task 2).
- `config.json` có giá trị sai ở một ô: chỉ ô đó về mặc định, audio vẫn tạo được (Task 1).

## Các file

| File | Việc |
|---|---|
| `src/core/providers/limits.ts` (mới) | Kiểu, hằng số, trần theo provider; thuần |
| `src/core/providers/limits-config.ts` (mới) | Đọc, kiểm, ghi `ttsLimits` |
| `src/core/providers/rate-gate.ts` (mới) | `TtsGate`: chờ, ghi lịch sử, `tts-history.json` |
| `src/core/limiter.ts`, `src/core/pipeline.ts` | Số lượt cùng lúc thay đổi được, `beforeCall` |
| `src/core/library/worker.ts` | Nối giới hạn theo provider, sự kiện `limit-wait` |
| `src/main/{controller,api,oplog}.ts`, `src/shared/ipc.ts` | Lệnh và trạng thái chờ |
| `src/renderer/src/{TtsLimitRow,SettingsScreen,Sidebar}.tsx`, `view.ts` | Hàng ô, dòng chờ |

---

### Task 1: Cấu hình giới hạn

**Files:**
- Create: `src/core/providers/limits.ts`, `src/core/providers/limits-config.ts`
- Modify: `src/core/providers/config.ts` (`writeEntry`, chỗ xoá `pauses` khi gỡ provider)
- Test: `src/core/providers/limits-config.test.ts`

**Interfaces:**
- Consumes: `SourceLimit`, `LimitField`, `LIMIT_MAX` từ `core/sources/limits.ts`; `readUserConfig`, `updateUserConfig`; `InputError` từ `core/text/loader`.
- Produces, trong `limits.ts`:
  ```ts
  export type TtsLimit = SourceLimit & { parallel: number };
  export type TtsLimitPatch = Partial<TtsLimit>;
  export const DEFAULT_TTS_LIMIT: TtsLimit; // { parallel: 2, perSecond: null, perMinute: null, perHour: null }
  export const maxParallel: (providerId: string) => number; // "edge" → 8, khác → 32
  ```
- Produces, trong `limits-config.ts`:
  ```ts
  export function readTtsLimit(id: string, env?: Env): TtsLimit; // không bao giờ ném lỗi
  export function ttsLimitIsDefault(id: string, env?: Env): boolean;
  export function saveTtsLimit(id: string, patch: TtsLimitPatch | null, env?: Env): Promise<void>; // null = về mặc định
  ```

- [ ] **Step 1: Viết test hỏng.** Dùng `cfgEnv`, `write`, `fileOf` như `pauses.test.ts`.

```ts
const D = { parallel: 2, perSecond: null, perMinute: null, perHour: null };

test("no entry: the default, for edge and for a custom provider", () => {
  const env = cfgEnv();
  expect(readTtsLimit("edge", env)).toEqual(D);
  expect(readTtsLimit("c-ab12cd", env)).toEqual(D);
  expect(ttsLimitIsDefault("edge", env)).toBe(true);
});

test("a bad field falls back alone, the good ones stay", () => {
  const env = cfgEnv();
  write(env, { ttsLimits: { edge: { parallel: 9, perSecond: 1.5, perMinute: 40, perHour: "x" } } });
  expect(readTtsLimit("edge", env)).toEqual({ ...D, perMinute: 40 });
});

test.each([[[1]], ["x"], [{ edge: 3 }]])("a broken ttsLimits %j gives the default", (bad) => {
  const env = cfgEnv();
  write(env, { ttsLimits: bad });
  expect(readTtsLimit("edge", env)).toEqual(D);
});

test("a patch keeps the other fields; only what differs from the default is stored", async () => {
  const env = cfgEnv();
  write(env, { library: "/x" });
  await saveTtsLimit("edge", { parallel: 4 }, env);
  await saveTtsLimit("edge", { perMinute: 40 }, env);
  expect(fileOf(env)).toEqual({ library: "/x", ttsLimits: { edge: { parallel: 4, perMinute: 40 } } });
  expect(ttsLimitIsDefault("edge", env)).toBe(false);
  await saveTtsLimit("edge", { parallel: 2, perMinute: null }, env);
  expect(fileOf(env)).toEqual({ library: "/x" });
});

test("null removes only that provider's entry", async () => {
  const env = cfgEnv();
  write(env, { ttsLimits: { edge: { parallel: 3 }, "c-ab12cd": { parallel: 32 } } });
  await saveTtsLimit("edge", null, env);
  expect(fileOf(env)).toEqual({ ttsLimits: { "c-ab12cd": { parallel: 32 } } });
});

test("out of range is refused and nothing is written", async () => {
  const env = cfgEnv();
  await expect(saveTtsLimit("edge", { parallel: 9 }, env)).rejects.toThrow("Số đoạn cùng lúc phải là số nguyên từ 1 đến 8.");
  await expect(saveTtsLimit("c-ab12cd", { parallel: 33 }, env)).rejects.toThrow("Số đoạn cùng lúc phải là số nguyên từ 1 đến 32.");
  await expect(saveTtsLimit("edge", { perSecond: 0 }, env)).rejects.toThrow("Giới hạn lượt/giây phải là số nguyên từ 1 đến 100.");
  await expect(saveTtsLimit("edge", { perMinute: 6001 }, env)).rejects.toThrow("Giới hạn lượt/phút phải là số nguyên từ 1 đến 6.000.");
  await expect(saveTtsLimit("edge", { perHour: 1.5 }, env)).rejects.toThrow("Giới hạn lượt/giờ phải là số nguyên từ 1 đến 360.000.");
  expect(existsSync(configFile(env))).toBe(false);
});
```

  Thêm test "removing a provider removes its limits in the same write": file có provider custom `c-ab12cd` cùng `pauses` và `ttsLimits` của nó và của `edge`; sau `removeCustomProvider("c-ab12cd", env)` thì cả hai khoá chỉ còn `edge`.

- [ ] **Step 2:** `npx vitest run src/core/providers/limits-config.test.ts`. Mong đợi: FAIL vì chưa có module.
- [ ] **Step 3: Cài đặt.** Khoá `ttsLimits` rỗng thì bỏ hẳn khỏi file, như `savePauses`. Mọi lỗi giá trị là `InputError`. Trong `writeEntry`, xoá cả `pauses[id]` và `ttsLimits[id]`.
- [ ] **Step 4:** `npx vitest run src/core/providers` và `npm run typecheck`, chạy song song. Mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(tts): đọc và lưu giới hạn tốc độ của từng provider`.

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

### Task 6: Giao diện, e2e và tài liệu

**Files:**
- Create: `src/renderer/src/TtsLimitRow.tsx`, `scripts/e2e/flows/tts-limit.mjs`
- Modify: `src/renderer/src/view.ts` (`queueView`, hàm mới), `SettingsScreen.tsx` (hàng provider `kind === "tts"`), `Sidebar.tsx`, `styles.css` nếu cần, `scripts/e2e/flows/run-all.mjs`, `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md`, `AGENTS.md`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: `api.ttsLimits`, `api.setTtsLimit`, `api.resetTtsLimit`, `queueStatus().limitWait` (Task 5); `limitInput` có sẵn.
- Produces, trong `view.ts`: `parallelInput(text: string, max: number): { value: number } | { error: string }`; `QueueView` thêm `wait?: string`, chỉ có khi đang chờ.

- [ ] **Step 1: Viết test hỏng** trong `view.test.ts`.

```ts
test("parallelInput: a whole number in range, never empty", () => {
  expect(parallelInput(" 4 ", 8)).toEqual({ value: 4 });
  for (const bad of ["", "0", "9", "1,5", "abc"]) expect(parallelInput(bad, 8)).toEqual({ error: "Từ 1 đến 8" });
  expect(parallelInput("32", 32)).toEqual({ value: 32 });
});

// base, names, clock, cur: như các test queueView có sẵn
test("queueView: the wait for a provider's limit", () => {
  const q = { ...base, current: cur, limitWait: { provider: "edge", until: 1 } } as any;
  expect(queueView(q, names, () => "14:03", { edge: "Edge" }).wait).toBe("Đã đạt giới hạn của Edge, tiếp tục lúc 14:03.");
  expect(queueView({ ...q, paused: true, pauseReason: "tay" }, names, () => "14:03").wait).toBeUndefined();
  expect("wait" in queueView({ ...q, limitWait: null }, names, () => "14:03")).toBe(false);
});
```

- [ ] **Step 2:** `npx vitest run src/renderer/src/view.test.ts`. Mong đợi: hai test mới FAIL.
- [ ] **Step 3: Cài đặt giao diện.**
  - `TtsLimitRow({ view, name }: { view: TtsLimitView; name: string })`: theo `SourceLimitRow`, cùng class `limit-boxes`, `limit-box`, `set-number`; gốc là `<div className="source-limit" data-tts-limit={view.provider}>`. Gõ dở không bị mất khi màn hình tải lại.
  - Bốn ô theo thứ tự: `đoạn cùng lúc`, `lượt/giây`, `lượt/phút`, `lượt/giờ`; `aria-label` là `<name> <nhãn ô>`. Ba ô sau có placeholder "Không giới hạn".
  - Nút **Lưu** và **Về mặc định**. Thông báo: `Đã lưu giới hạn của <name>.` và `Đã đưa <name> về giới hạn mặc định.`
  - Hàng nằm dưới từng provider TTS. Một dòng chú thích cho cả nhóm TTS: "Tăng "đoạn cùng lúc" để đọc nhanh hơn, nhưng dễ bị dịch vụ chặn hơn. Ba ô còn lại dùng để hãm lại."
  - `Sidebar.tsx`: hiện `v.wait` ngay dưới `v.progress`, class `muted queue-progress`.
- [ ] **Step 4:** Chạy song song `npx vitest run src/renderer` và `npm run typecheck`. Mong đợi: PASS, gồm `style-guard.test.ts`.
- [ ] **Step 5: E2e `tts-limit.mjs`**, thêm `"tts-limit"` vào `run-all.mjs`. `flow.opts = { withChapter: false }`; provider giả đóng vai Edge.
  1. Cài đặt: ô `Edge đoạn cùng lúc` là `2`; gõ `9` thì báo "Từ 1 đến 8" và nút Lưu tắt.
  2. Đặt `4` và `lượt/phút` = `1`, Lưu; `config.json` có `ttsLimits.edge` = `{ parallel: 4, perMinute: 1 }`.
  3. `relaunch`: hai ô vẫn là `4` và `1`.
  4. Thêm một chương khoảng 4.000 ký tự; thanh bên hiện "Đã đạt giới hạn của Edge, tiếp tục lúc …".
  5. Bấm **Về mặc định**; chương thành `co-audio` trong 20 giây (không đợi hết phút), dòng chờ biến mất, `config.json` không còn `ttsLimits`.
  6. Không có lỗi console.
- [ ] **Step 6: Tài liệu.** `nghiep-vu.md`: thêm BR-23 đúng mục "Quy tắc" của spec, sửa Bước 7. `thiet-ke-he-thong.md`: các file mới, `concurrency`/`beforeCall`, `ttsLimits`, `tts-history.json`, sự kiện `limit-wait`. `AGENTS.md`: một gạch đầu dòng trỏ tới spec.
- [ ] **Step 7: Kiểm tra cuối.** `npm run check`, rồi `node scripts/e2e/flows/tts-limit.mjs` và `node scripts/e2e/flows/source-limit.mjs` chạy song song. Mong đợi: tất cả PASS, hai flow in `OK`.
- [ ] **Step 8:** Commit `feat(ui): chỉnh tốc độ từng provider TTS trong Cài đặt`.
