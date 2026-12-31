### Task 5: Client hỏi gate trước mỗi lượt gọi

**Files:**
- Create: `src/core/sources/gate.ts`, `src/core/sources/gate.test.ts`
- Modify: `src/core/sources/http.ts`, `errors.ts`, `types.ts`, ba file nguồn (kiểu `ctx.http`), `src/core/library/downloads.ts`, `src/main/controller.ts`, `src/main/api.ts`, các test đang tạo `PoliteClient`
- Test: `src/core/sources/http.test.ts`

**Interfaces:**
- Consumes: Task 2, 3, 4.
- Produces:

```ts
// gate.ts
export type GateQuery = { source: string; host: string; tried: ReadonlySet<string> }; // tried: ips this request already used
export type Exit = { ip: string; faultKey: string; fetch: typeof fetch }; // faultKey = ip, but for a {session} line its id
export type GateStep =
  | { kind: "go"; exit: Exit }
  | { kind: "wait"; why: "limit" | "checking"; until: number | null }
  | { kind: "stop"; error: Error };
export type CallResult = { status: number; retryAt: number | null } | { failed: FaultKind } | { aborted: true };
export type GateEvent =
  | { type: "ip-fault"; fault: Fault }
  | { type: "switched"; source: string; from: string; to: string; kind: FaultKind }
  | { type: "changed" }; // block record, faults, binding or check results changed
export interface SourceGate {
  next(q: GateQuery): GateStep;
  report(q: GateQuery, exit: Exit, startedAt: number, r: CallResult): Promise<void>;
  /** The user pressed continue: with no usable IP left, drop the fault that ends soonest. */
  resumeEarly(source: string): void;
  /** Resolves at the next change of limits, mode, list or checks: a waiting request then asks again. */
  changed(): Promise<void>;
  touch(): void;
}
/** The table "Kết quả" of the spec: records the call, counts failures in a row per (faultKey, host), adds the fault and the block record. */
export class FaultRules {
  constructor(o: { history: SourceHistory; limitOf: (source: string) => SourceLimit; now: () => number; onEvent: (e: GateEvent) => void });
  apply(q: GateQuery, exit: Exit, startedAt: number, r: CallResult, usableIps: number): Fault | null;
  forget(faultKey: string): void; // zero the counters of one IP
}
export class HomeGate implements SourceGate {
  constructor(o: { history: SourceHistory; rules: FaultRules; limitOf: (source: string) => SourceLimit; nameOf: (source: string) => string; fetch?: typeof fetch; now?: () => number });
}
// http.ts: options lose minGapMs, networkBackoffMs, limitBackoffMs, fetch, sourceName; gain `gate: SourceGate`, `nameOf`
export type SourceHttp = { getText: …; getBytes: … }; // today's signatures
class PoliteClient { forSource(sourceId: string): SourceHttp }
// types.ts
export type SourceWait = { why: "limit"; until: number } | { why: "checking" };
SourceCtx.http: SourceHttp
// errors.ts
SourceLimited, SourceRefused: add `readonly ip: string | null`
class SourceBusy extends Error { code = "SourceBusy"; retryAt: number | null } // an interactive request that would wait over 10 s
class SourceNoExit extends Error { code = "SourceNoExit"; reason: "empty" | "not-chosen" | "dead"; retryAt: number | null }
```

**Vòng lặp của một yêu cầu** (cho cả `robots.txt` và mỗi bước chuyển hướng):

```text
tried = {}; serverErrors = 0
loop:
  take the lane; step = gate.next({source, host, tried})
  wait: until - now <= 1000 → sleep holding the lane, loop
        else release the lane; interactive and (until - now > 10 s, or still checking after 10 s) → SourceBusy
        onWait; sleep until `until` or gate.changed(), whichever first; loop
  stop: throw step.error
  go:   tried += exit.ip; call; await gate.report(...)
        2xx/3xx/404 → as today
        5xx → serverErrors += 1; the third throws SourceTransient(status)
        429, 401, 403, failed → loop (the gate knows whether an IP is left)
        user abort → report {aborted}, throw AbortError
```

- [ ] **Step 1: Viết test hỏng** cho `HomeGate` và client, đồng hồ giả:
  - `429 three times: calls 200 ms apart, Retry-After not waited, then SourceLimited`: header `"60"`, đúng 3 lượt, tổng thời gian ngủ `< 1000`; `retryAt` là giờ hết `Retry-After`; không có header thì `+600_000`.
  - `429, 429, 200, 429, 429, 200`: không lỗi IP. `failures of two requests on one IP add up`: yêu cầu 1 hỏng 2 lần rồi bị huỷ, yêu cầu 2 hỏng 1 lần → IP lỗi.
  - `403 calls once and marks 24 h`; `503 calls three times, SourceTransient status 503, no fault`; `robots disallow and a login redirect call once, no fault`; `404 is not a failure and resets the count`.
  - `home network error: three calls, SourceTransient, no fault` (IP nhà không bị loại ở nguồn khác khi rớt mạng).
  - `after a fault the next request makes no call`; `another host still works`; `after the fault ends the IP is used again`; `resumeEarly lets one IP through before that`.
  - `the block record is made at the first 429, even when the retry succeeds`: `m` không tính các lần 429.
  - `an aborted call is in the history but not a failure` (Review Focus 1): 3 lần huỷ liền → không lỗi IP.
  - `limits`: `perMinute: 2` → lượt thứ ba chờ tới giây 60, `onWait` nhận `{ why: "limit" }`; trong lúc đó lượt `interactive` ở host khác chạy được. Lượt `interactive` cùng host nhận `SourceBusy`, không gọi.
  - `raising the limit and touch() wakes a waiting request at once` (Review Focus 2).
  - `robots.txt, redirect hops and covers on another host are counted, under the same source limit`.
- [ ] **Step 2:** `npx vitest run src/core/sources`. Expected: FAIL.
- [ ] **Step 3: Cài đặt.** Lỗi 401 xử lý như 403. Chỉ `faultKey` khác `HOME_IP` mới nhận lỗi `connect`/`timeout`/`cert`. Bản ghi bị chặn tạo khi bộ đếm đi từ 0 lên 1 với 429, và ở mọi 401/403.
- [ ] **Step 4: Nối.** `ctx.http = client.forSource(source.id)` trong `runDownloads` và `api.ts`; `knownCovers` thành `Map<url, sourceId>` để `discoverCover` biết nguồn mà không đổi tham số. `controller.http()` dựng `SourceHistory` (`source-history.json` trong `configDir`), `HomeGate`, client; bỏ `N2A_SOURCE_MIN_GAP_MS`; `flush()` khi thoát. `HomeGate` không được truyền `fetch` thì dùng `guardedFetch()`. Test nguồn cũ dùng một hàm chung `testHttp(fetch)` với cả ba ô `null`.
- [ ] **Step 5:** `npx vitest run src && npm run typecheck && git grep -n "minGapMs\|N2A_SOURCE_MIN_GAP_MS" -- src`. Expected: PASS, và `git grep` không ra dòng nào.
- [ ] **Step 6: Commit** `feat(sources): tải theo giới hạn của nguồn, thử lại ngay 2 lần rồi dừng`.

