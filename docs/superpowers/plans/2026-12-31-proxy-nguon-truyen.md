# Giới hạn tải và proxy cho nguồn truyện Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mỗi nguồn truyện tải theo giới hạn người dùng đặt, có đề xuất khi bị chặn, và có thể đi qua danh sách proxy theo ba chế độ.

**Architecture:** `PoliteClient` hỏi một `SourceGate` trước mỗi lượt gọi: gọi qua IP nào, chờ đến lúc nào, hay dừng. `HomeGate` là IP nhà, `ProxyPool` là danh sách proxy; cả hai dùng chung `SourceHistory` (lượt gọi, IP lỗi, đề xuất). Dấu dừng nguồn vẫn là bảng `source_stops` của nhánh `dieu-khien-tai-truyen`.

**Tech Stack:** TypeScript, Node 24, Electron 45, React, vitest, playwright-core, `undici` 7.

**Spec:** [docs/superpowers/specs/2026-12-31-proxy-nguon-truyen-design.md](../specs/2026-12-31-proxy-nguon-truyen-design.md)

**Chạy ở đâu:** kế hoạch này chạy trọn trên GitHub runner, chỉ với trang giả, proxy giả và mô phỏng. Mọi việc cần proxy thật hay trang thật nằm ở [kế hoạch chạy thật](2026-12-31-proxy-nguon-truyen-chay-that.md), người dùng chạy trên máy mình.

## Global Constraints

- **Không gọi trang truyện hay proxy thật, bằng bất cứ cách nào**: app, script, `curl`, `fetch`, `WebFetch`, trình duyệt. Không chạy `npm run test:network`. Không tìm hay tải danh sách proxy trên mạng, không gọi trang kiểm IP thật. Cần biết một trang thật trả lời thế nào thì dùng fixture đã có; thiếu thì ghi vào mục "Cần người kiểm tra", không tự đi lấy.
- Mọi máy chủ giả nghe trên loopback. Kết nối thật của nguồn và proxy phải đi qua `net-guard.ts` (Task 1). Không gỡ hay nới khoá này để test qua được.

- Nhánh này đã gộp sẵn code của `dieu-khien-tai-truyen` (PR #39, có thể chưa vào `main`), tới commit `796401b821`. Chỉ soát thay đổi **sau** commit đó: final review dùng `796401b821..HEAD`, không soát lại code của PR #39. Không tự merge hay rebase thêm nhánh nào.
- Tên hàm của phần đó lấy từ [kế hoạch của nó](2026-12-31-dieu-khien-tai-truyen.md); code thật khác thì theo code thật. Kế hoạch này **thay** `networkBackoffMs`, `limitBackoffMs`, `restUntil` và `SourceWait.attempt` của nó; test cũ về chờ 5/15/30/60 giây và chờ `Retry-After` sửa theo luật mới.
- Mặc định 5 lượt/giây, phút và giờ để trống, là **một** hằng số trong `limits.ts`. `config.json` chỉ chứa số người dùng đã đặt.
- Chỉ lệnh của người dùng được ghi giới hạn. `src/core/proxy`, `http.ts`, `gate.ts`, `suggest.ts`, `history.ts` không import `setSourceLimit`.
- 3 lần gọi lỗi liền trên một (IP, trang) thì IP lỗi. Không chờ `Retry-After`, không lùi. 429: lỗi đến hết `Retry-After`, không có thì 10 phút. Kết nối, quá giờ, chứng chỉ: 30 phút, mọi trang. 401/403: 24 giờ, trang đó. 407: đến khi sửa dòng.
- Nối qua proxy tối đa 5 giây, cả lượt 30 giây. Kiểm proxy: 20 cái một lúc, 8 giây mỗi cái, `https://www.cloudflare.com/cdn-cgi/trace`. Tối đa 500 dòng.
- Nguồn bật proxy không bao giờ gọi thẳng. Không bao giờ tắt kiểm tra chứng chỉ.
- Mật khẩu proxy không có trong API trả về giao diện, log, thông báo lỗi, file xuất.
- Mỗi trang một lượt một lúc; user-agent `n2a/<phiên bản>`; `robots.txt`; không đổi schema thư viện.
- `core` không import Electron. Chữ cho người dùng tiếng Việt, comment tiếng Anh, không emoji trong `*.tsx` (dùng icon `lucide-react`). Không test nào gọi trang hay proxy thật; không có nội dung truyện thật trong repo.
- Sau mỗi task: `npm run typecheck` và các test đã nêu PASS trước khi commit.

## Review Focus

1. Bấm Dừng (hoặc tắt app) khi một lượt gọi đang chạy: lượt bị cắt không tính là IP lỗi (Task 5).
2. Đang chờ giới hạn giờ, người dùng nâng giới hạn: tải tiếp ngay, không đợi hết giờ cũ (Task 5, Task 7).
3. Đồng hồ máy bị chỉnh lùi: lượt gọi ghi ở tương lai không làm nguồn đứng hàng giờ (Task 2).
4. Đề xuất đổi đúng lúc người dùng bấm Áp dụng: không lưu một số họ chưa thấy (Task 6).
5. Rớt mạng khi đang kiểm cả danh sách, hoặc khi chỉ có một proxy: không proxy nào bị loại 30 phút (Task 9, Task 11).

## File Structure

| File | Việc |
|---|---|
| `src/core/sources/net-guard.ts`, `vitest.offline.ts` (mới) | Khoá mạng ngoài |
| `src/core/sources/limits.ts` (mới) | Kiểu giới hạn, mặc định, bao giờ được gọi tiếp |
| `src/core/sources/history.ts` (mới) | Lượt gọi, IP lỗi, bản ghi bị chặn, IP mỗi nguồn bám; `source-history.json` |
| `src/core/sources/suggest.ts` (mới) | Tính đề xuất, hàm thuần |
| `src/core/sources/gate.ts` (mới) | `SourceGate`, luật lỗi dùng chung, `HomeGate` |
| `src/core/sources/http.ts`, `errors.ts`, `types.ts`, `config.ts` | Client hỏi gate; lỗi dừng; đọc ghi cấu hình |
| `src/core/proxy/parse.ts`, `store.ts` (mới) | Dòng proxy; `proxies.txt` |
| `src/core/proxy/transport.ts`, `check.ts` (mới) | Đường hầm, phân loại lỗi; kiểm proxy |
| `src/core/proxy/modes.ts`, `pool.ts` (mới) | Chọn IP (thuần); trạng thái, thử mạng, `SourceGate` |
| `src/core/library/{source-stop,library}.ts` | Loại dừng mới, luật sang ngày mới |
| `src/core/proxy/sim/` (mới) | Mô phỏng trang và proxy, chỉ dùng trong test |
| `src/main/{controller,api,index,oplog,queue-notify}.ts`, `src/shared/ipc.ts` | Nối gate, lệnh, thông báo, log |
| `src/shared/source-text.ts` (mới) | Câu chữ dùng ở cả main và renderer |
| `src/renderer/src/{SourceBlockedNotice,ProxySettings}.tsx` (mới), các màn hình, `view.ts` | Giao diện |
| `scripts/try-proxy-source.mjs`, `scripts/e2e/**` | Chạy thử tay, e2e |

Hai chỗ khác bản spec đầu, cùng hành vi:

- Thêm `gate.ts`, để phần 1 chạy với IP nhà mà chưa cần proxy.
- `transport.ts` **không** dùng `undici.ProxyAgent`. Đo ngày 2026-12-31 với undici 7.30.2: proxy cắt kết nối thì `ProxyAgent` tự gọi `CONNECT` lại liên tục, 4.952 lần trong 3 giây, và chỉ báo "quá giờ". Dùng `undici.Agent` với hàm `connect` riêng thì đúng 1 lần, và lỗi có mã rõ.

---

## Phần 1: Giới hạn, đề xuất, thông báo (IP nhà)

### Task 1: Khoá mạng ngoài

**Files:**
- Create: `src/core/sources/net-guard.ts`, `src/core/sources/net-guard.test.ts`, `vitest.offline.ts`
- Modify: `vitest.config.ts` (thêm `vitest.offline.ts` vào `setupFiles`; **không** thêm vào `vitest.network.config.ts`), `src/main/controller.ts`, ba file `*.network.test.ts`, `scripts/e2e/lib/harness.mjs`, `scripts/e2e/packaged.mjs`

**Interfaces:**
- Produces:

```ts
/** False on GitHub Actions or with N2A_LOOPBACK_ONLY=1: story sites and proxies may then only be on this machine. */
export function outsideAllowed(env?: Env): boolean;
/** Throws `OutsideBlocked` for a host that is not loopback while outside calls are not allowed. */
export function assertHostAllowed(host: string, env?: Env): void;
/** The global fetch behind that check: the only real fetch of the source and proxy code. */
export function guardedFetch(env?: Env): typeof fetch;
```

- [ ] **Step 1: Viết test hỏng.**
  - `outsideAllowed`: `{}` → `true`; `{ GITHUB_ACTIONS: "true" }`, `{ N2A_LOOPBACK_ONLY: "1" }` → `false`.
  - Khi bị khoá: `127.0.0.1`, `127.0.0.12`, `localhost`, `::1` qua được; `truyenhh.com`, `1.2.3.4`, `127.0.0.1.evil.test` ném `OutsideBlocked`, không mở socket.
  - `a unit test cannot open an outside connection`: `fetch("https://example.invalid/")` và `net.connect(80, "1.2.3.4")` đều bị `vitest.offline.ts` chặn trước khi tra DNS.
- [ ] **Step 2:** `npx vitest run src/core/sources/net-guard.test.ts`. Expected: FAIL.
- [ ] **Step 3: Cài đặt.** `vitest.offline.ts` thay `net.Socket.prototype.connect`: chỉ cho loopback và đường dẫn socket cục bộ (đã thử ngày 2026-12-31: 1.460 test hiện có vẫn PASS). `controller.http()` dùng `guardedFetch`. `harness.mjs` và `packaged.mjs` luôn đặt `N2A_LOOPBACK_ONLY=1`. Test mạng của ba nguồn dùng `describe.skipIf(!outsideAllowed())`.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `test: khoá mạng ngoài khi chạy test và trên GitHub Actions`.

### Task 2: Giới hạn và cấu hình

**Files:**
- Create: `src/core/sources/limits.ts`, `src/core/sources/limits.test.ts`
- Modify: `src/core/sources/config.ts`
- Test: `src/core/sources/config.test.ts`, test của `src/core/providers/transfer.ts`

**Interfaces:**
- Produces:

```ts
// limits.ts
export type SourceLimit = { perSecond: number | null; perMinute: number | null; perHour: number | null };
export type LimitField = keyof SourceLimit;
export const DEFAULT_LIMIT: SourceLimit; // 5, null, null
export const LIMIT_MAX: Record<LimitField, number>; // 100, 6000, 360000; the minimum is 1
/** Earliest time the next call may start (<= now: at once). `calls`: start times, ascending. `retry`: only perSecond holds it. */
export function nextCallAt(limit: SourceLimit, calls: readonly number[], now: number, retry?: boolean): number;
// config.ts
export function sourceLimit(id: string, env?: Env): SourceLimit; // the user's fields over DEFAULT_LIMIT
export function sourceLimitIsDefault(id: string, env?: Env): boolean;
export function setSourceLimit(id: string, patch: Partial<SourceLimit> | null, env?: Env): Promise<void>; // null removes `limit`
export function sourceUsesProxy(id: string, env?: Env): boolean; // default false
export function setSourceUsesProxy(id: string, on: boolean, env?: Env): Promise<void>;
```

- [ ] **Step 1: Viết test hỏng.**
  - `nextCallAt`: `(5,–,–)`, `calls=[1000]`, `now=1050` → `1200`; `calls=[]` → `<= now`. `perSecond: 3` cách `334` ms.
  - `perMinute: 2`, `calls=[0, 10_000]`, `now=20_000` → `60_000`; `now=60_000` → được gọi. `perHour` tương tự với `3_600_000`. Ba ô cùng đặt thì lấy giờ muộn nhất.
  - `retry: true` bỏ qua phút và giờ, vẫn giữ giây. Cả ba ô `null` → luôn được gọi.
  - `calls after now are ignored` (Review Focus 3): `calls=[now + 7_200_000]` → `<= now`.
  - Cấu hình: chưa đặt gì → `DEFAULT_LIMIT` và file không có khoá `limit`. Đặt `{ perMinute: 16 }` → file chỉ có `perMinute`, `sourceLimit` trả `{5,16,null}`. Đặt `{ perSecond: null }` → không giới hạn giây, không quay về 5. `null` xoá `limit`, giữ `enabled` và `proxy`.
  - Giá trị sai trong file (`0`, `1.5`, `"16"`, quá mức) → ô đó dùng mặc định. `setSourceLimit` với các giá trị đó → `InputError`, file không đổi.
  - `transfer`: xuất cài đặt khi có `limit`, `proxy` và nhóm `proxy` → file xuất không chứa ba thứ đó.
- [ ] **Step 2:** `npx vitest run src/core/sources src/core/providers`. Expected: FAIL.
- [ ] **Step 3: Cài đặt** theo Interfaces; ghi qua `updateUserConfig` như `setSourceEnabled`.
- [ ] **Step 4:** Chạy lại lệnh Step 2 và `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sources): giới hạn tải theo giây, phút, giờ cho từng nguồn`.

### Task 3: Lịch sử gọi

**Files:**
- Create: `src/core/sources/history.ts`, `src/core/sources/history.test.ts`

**Interfaces:**
- Consumes: `Suggestion` (kiểu, khai báo trong `suggest.ts` ở task này, hàm ở Task 4).
- Produces:

```ts
// suggest.ts
export type Suggestion =
  | { kind: "set"; field: LimitField; value: number; wholeSource: boolean }
  | { kind: "keep"; reason: "refused" | "few-calls" | "shared-ip" | "lowest" };
// history.ts
export const HOME_IP = "home";
export type FaultKind = "limited" | "refused" | "connect" | "timeout" | "cert" | "auth";
/** host null = every site; until null = until the proxy line is edited. */
export type Fault = { ip: string; host: string | null; source: string; kind: FaultKind; at: number; until: number | null };
export type BlockRecord = { source: string; host: string; ip: string; status: number; at: number; m: number; h: number; suggestion: Suggestion; dismissed: boolean };
export class SourceHistory {
  /** file null = memory only. A missing or broken file is an empty history. */
  static load(file: string | null, o?: { now?: () => number; saveDelayMs?: number }): SourceHistory;
  recordCall(host: string, ip: string, at: number, ok: boolean): void;
  calls(host: string, ip: string): readonly number[]; // start times of the last 60 min, ok or not
  facts(host: string, ip: string, at: number): { m: number; h: number; last10: number; otherBestHour: number }; // ok calls only
  crowd(host: string, at: number): { blockedEarly: number; lastMinute: number };
  addFault(f: Fault): void;
  faultOf(ip: string, host: string): Fault | null; // a running one, for this host or every host
  faults(): Fault[];
  removeFault(f: Fault): void;
  setBlock(b: BlockRecord): void;
  blockOf(source: string): BlockRecord | null;
  dismissBlock(source: string): void;
  bound(source: string): string | null;
  setBound(source: string, proxyId: string | null): void;
  flush(): Promise<void>;
}
```

- [ ] **Step 1: Viết test hỏng.**
  - `calls` chỉ giữ 60 phút, đúng thứ tự, tách theo host và theo IP.
  - `facts`: 20 lượt tốt trong 60 giây và 40 lượt trước đó trong giờ → `m=20, h=60`; lượt lỗi không tính; `last10` đếm 10 giây cuối.
  - `otherBestHour`: IP khác gọi 30 lượt trong một giờ, 20 giờ trước → `30`; giờ có lần bị chặn thì không tính; quá 24 giờ thì mất; không lấy chính IP đang hỏi.
  - `crowd`: ba IP bị chặn trong 10 phút, `h` là 0, 2, 3 → `blockedEarly = 3`; IP có `h = 4` không tính; cùng một IP hai lần tính một.
  - `faultOf`: hết giờ → `null`; `host: null` khớp mọi host; lỗi ở host này không khớp host khác.
  - Ghi, `flush`, `load` lại: `calls`, `faults`, `blockOf`, `bound` giống hệt. File rác → rỗng, không ném lỗi.
  - `a day at 3 calls a second keeps the file under 1 MB`: 259.200 lượt với đồng hồ giả.
- [ ] **Step 2:** `npx vitest run src/core/sources/history.test.ts`. Expected: FAIL.
- [ ] **Step 3: Cài đặt.** Lượt gọi giữ từng cái trong 60 phút; phần cũ hơn chỉ giữ số lượt tốt theo từng phút trong 24 giờ, kèm cờ phút đó có bị chặn không. Ghi file tạm rồi rename, tuần tự, gộp trong `saveDelayMs` (mặc định 5000); `addFault`, `setBlock`, `setBound` ghi ngay. Lỗi ghi file không làm hỏng việc tải.
- [ ] **Step 4:** Chạy lại và `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sources): lịch sử lượt gọi theo trang và IP`.

### Task 4: Tính đề xuất

**Files:**
- Modify: `src/core/sources/suggest.ts`
- Create: `src/core/sources/suggest.test.ts`

**Interfaces:**
- Consumes: `SourceLimit` (Task 2), `Suggestion`, `BlockRecord` (Task 3).
- Produces:

```ts
export type SuggestInput = {
  status: number; limit: SourceLimit;
  m: number; h: number; last10: number; otherBestHour: number;
  crowd: { blockedEarly: number; lastMinute: number }; usableIps: number;
};
export function suggest(i: SuggestInput): Suggestion;
/** What Settings and the notice show; null once dismissed, or once the limit is at or below the suggested value. */
export function openSuggestion(b: BlockRecord | null, limit: SourceLimit): Suggestion | null;
```

- [ ] **Step 1: Viết test hỏng**, `test.each`. Không ghi gì thêm thì `status 429`, `last10 = 0`, `otherBestHour = 0`, `crowd {0,0}`, `usableIps 1`, giới hạn `(5,–,–)`:

| `m`, `h` | Khác | Kết quả |
|---|---|---|
| 20, 20 | | `perMinute` 16 |
| 12, 20 | | `perMinute` 9 |
| 28, 28 | `last10` 28, giới hạn `(5,60,–)` | `perSecond` 2 |
| 16, 60 | giới hạn `(5,16,–)` | `perHour` 48 |
| 10, 10 | `last10` 10, giới hạn `(5,60,–)` (ô giây ra 0) | `perMinute` 8 |
| 28, 28 | `last10` 28, giới hạn `(2,60,–)` | giữ, `lowest` |
| 2, 2 | | giữ, `few-calls` |
| 20, 20 | `status` 403 | giữ, `refused` |
| 20, 20 | `otherBestHour` 30 | giữ, `shared-ip` |
| 20, 20 | `otherBestHour` 29 | `perMinute` 16 |
| 1, 1 | `crowd {3, 40}`, `usableIps` 4 | `perMinute` 8, `wholeSource` |
| 5, 5 | giới hạn `(5,1,–)` | giữ, `lowest` |

  Thêm: `openSuggestion` trả `null` khi `dismissed`, khi giới hạn đã bằng hoặc thấp hơn số đề xuất; đề xuất `keep` vẫn được trả về.
- [ ] **Step 2:** `npx vitest run src/core/sources/suggest.test.ts`. Expected: FAIL.
- [ ] **Step 3: Cài `suggest`** đúng thứ tự bảng "Cách tính đề xuất" của spec. Ô giây = `floor(0.8 * last10 / 10)`. Mọi số ra: làm tròn xuống, ít nhất 1, và phải thấp hơn ô đang đặt, không thì `lowest`.
- [ ] **Step 4:** Chạy lại. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sources): đề xuất giới hạn khi IP bị chặn`.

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

### Task 6: Dừng nguồn, lệnh, thông báo hệ thống, log

**Files:**
- Create: `src/shared/source-text.ts`, `src/shared/source-text.test.ts`
- Modify: `src/core/library/source-stop.ts`, `library.ts`, `src/main/{controller,api,index,oplog,queue-notify}.ts`, `src/shared/ipc.ts`, `src/renderer/src/api.ts`
- Test: `source-stop.test.ts`, `sourced.test.ts`, `controller.test.ts`, `oplog.test.ts`, `queue-notify.test.ts`

**Interfaces:**
- Consumes: Task 2–5; `sourceStops`, `resumeSource`, `DownloadStatus.wait` của nhánh trước.
- Produces:

```ts
type StopKind = "limited" | "network" | "broken" | "refused" | "layout" | "proxy"; // broken: 5xx; proxy: SourceNoExit
type BlockView = { ip: string; status: number; at: number; m: number; h: number; suggestion: Suggestion | null }; // via openSuggestion
type SourceLimitView = { source: string; name: string; limit: SourceLimit; isDefault: boolean; proxy: boolean; ipCount: number; stopped: boolean; block: BlockView | null };
// commands
sourceLimits(): SourceLimitView[]
setSourceLimit(source: string, patch: Partial<SourceLimit>): void
resetSourceLimit(source: string): void
applySuggestion(source: string, seen: { field: LimitField; value: number }, resume: boolean): void
dismissSuggestion(source: string): void
retrySource(source: string): void // Discover's "Thử lại": gate.resumeEarly only
// sourceStops() items also carry `block: BlockView | null`
// AppEvent adds
{ type: "source-ip"; source: string; name: string; from: string; to: string; kind: FaultKind } | { type: "sources-changed" }
// src/shared/source-text.ts (new): used by main (system notice) and the renderer
export const FAULT_NAME: Record<FaultKind, string>;
export function ipText(ip: string): string; // HOME_IP → "IP nhà"
export function limitText(field: LimitField, value: number): string; // "16 lượt/phút"
export function suggestionText(b: BlockView, limit: SourceLimit, ipCount: number, clock: (ms: number) => string): string;
```

  `FAULT_NAME`: `Gọi quá nhanh (429)`, `Trang từ chối IP (403)`, `Không kết nối được`, `Quá giờ`, `Sai chứng chỉ`, `Sai tài khoản proxy (407)`. Câu của `suggestionText`:

| Trường hợp | Chữ |
|---|---|
| Đề xuất đặt số | `Đề xuất: 16 lượt/phút cho mỗi IP (đang để trống). IP 1.2.3.4 bị chặn lúc 10:36 sau 20 lượt.` |
| Có nhiều IP | thêm ` Cả nguồn tối đa 240 lượt/phút với 15 IP.` |
| `wholeSource` | thêm ` Trang có thể giới hạn cả nguồn, đổi IP có thể không giúp.` |
| `few-calls` | `Nên giữ nguyên giới hạn: IP này có thể đã bị chặn từ trước.` |
| `shared-ip` | `Nên giữ nguyên giới hạn: IP này có thể đang có người dùng chung.` |
| `refused` | `Nên giữ nguyên giới hạn: trang từ chối IP hoặc nhận ra bot, giảm tốc có thể không giúp.` |
| `lowest` | `Giới hạn đã ở mức thấp nhất, nên nạp thêm proxy.` |

- [ ] **Step 1: Viết test hỏng.**
  - `sourceStopOf`: `SourceTransient` 503 → `broken`; không có mã → `network`; `SourceNoExit` → `proxy`; `SourceBusy` → `null`.
  - `queueDailyChecks` chỉ tự bỏ dấu `network` và `broken`; `limited`, `refused`, `proxy`, `layout` ở lại, kể cả khi `retryAt` đã qua. Sửa test cũ của nhánh trước theo luật này.
  - `a stopped source makes no call after reopening, after midnight, or after a limit change, until the user continues`; chương đang dở vẫn `chua-tai`; nguồn kia tải hết việc.
  - `every continue button calls resumeEarly once` (`test.each`: `resumeSource`, `resumeFetch`, `retryFetch`, `downloadChapters`), và `opening another library calls it zero times`.
  - `applySuggestion saves only the field shown`; `resume: true` thì tải tiếp. `a suggestion that changed since it was shown is refused` (Review Focus 4): `InputError` "Đề xuất vừa đổi, hãy xem lại.", config không đổi.
  - `nothing writes a limit without a command`: chạy tới khi bị 429 và dừng → `config.json` không đổi một byte.
  - `source-text.test.ts`: từng dòng của bảng trên.
  - `sourceLimits` cập nhật ngay sau lần 429 đầu, khi nguồn còn đang tải.
  - Thông báo hệ thống: `limited`/`refused`/`proxy` khi cửa sổ ẩn → tiêu đề `Đã dừng tải từ truyenhh.com`, nội dung là đề xuất nếu có; cửa sổ đang hiện → `null`; hai truyện cùng nguồn → một thông báo.
  - Log: `["warn", "source.ip-fault", { source, host, ip, kind, until }]`, `["info", "source.switched", { source, from, to, kind }]`.
- [ ] **Step 2:** `npx vitest run src/main src/core/library src/shared`. Expected: FAIL.
- [ ] **Step 3: Cài đặt.** Controller nhớ tập nguồn đang dừng của thư viện đang mở, lấy lại sau khi mở thư viện và sau `dailyChecks`. `wakeDownloads()` so với `lib.sourceStops()`: nguồn nào vừa hết dừng thì gọi `gate.resumeEarly` cho nguồn đó. Mọi lệnh sửa giới hạn gọi `gate.touch()`. Lệnh mới thêm vào allow-list IPC.
- [ ] **Step 4:** `npx vitest run src && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): lệnh giới hạn và đề xuất, dừng nguồn chờ người dùng`.

### Task 7: Giao diện phần 1 và e2e với IP nhà

**Files:**
- Create: `src/renderer/src/SourceBlockedNotice.tsx`, `scripts/e2e/flows/source-limit.mjs`
- Modify: `view.ts`, `SettingsScreen.tsx`, `StoryScreen.tsx`, `LibraryScreen.tsx`, `DiscoverScreen.tsx`, `StoryDetail.tsx`, `styles.css`; `scripts/e2e/lib/{harness,fixture-server,truyenhh-server,metruyenchu-server}.mjs`, `flows/{run-all,discover,source-check,source-stop}.mjs`, `packaged.mjs`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: Task 6.
- Produces, trong `view.ts`:

```ts
export function blockedNotice(stop: SourceStopView, o: { limit: SourceLimit; ipCount: number; canPickProxy: boolean }, clock: (ms: number) => string): { title: string; lines: string[]; actions: ("apply" | "edit" | "keep" | "pick-proxy")[] };
export function switchedText(e: { name: string; from: string; to: string; kind: FaultKind }): string;
```

  `SourceStopView` là một phần tử của `sourceStops()`. `canPickProxy` đúng khi nguồn dùng proxy ở chế độ Cố định; tới Task 14 luôn là `false`.

- Produces: `harness.mjs` có `fastSources(cfgDir)`, ghi `perSecond: 100` cho mọi nguồn vào `config.json`, thay `N2A_SOURCE_MIN_GAP_MS`.

- [ ] **Step 1: Viết test hỏng** cho câu chữ:

| Trường hợp | Chữ |
|---|---|
| Chuyển IP | `truyenhh.com chặn IP 1.2.3.4, chuyển sang 5.6.7.8`; lỗi kết nối: `Không kết nối được qua 1.2.3.4, chuyển sang 5.6.7.8` |
| Tiêu đề thông báo dừng | nhiều IP: `Đã dừng tải từ truyenhh.com: cả 15 IP đều bị chặn`; một IP: `Đã dừng tải từ truyenhh.com: IP nhà bị chặn` |
| Các dòng của thông báo | `Gần nhất: IP 1.2.3.4 (HTTP 429), sau 20 lượt trong 1 phút.` · `suggestionText` · `IP sớm nhất dùng lại được lúc 10:38.` |
| Chờ giới hạn / kiểm | `Đã đạt giới hạn tải, tiếp tục lúc 10:52` / `Đang kiểm proxy…` |
| Dừng `broken` / `proxy` | `truyenhh.com đang hỏng (HTTP 503)` / nguyên văn `message` |

  `actions` có `apply` chỉ khi đề xuất là `set`, `pick-proxy` chỉ khi `canPickProxy`. Bỏ các câu "thử lại lần 1/2" của nhánh trước.
- [ ] **Step 2:** `npx vitest run src/renderer`. Expected: FAIL. Cài `view.ts`, chạy lại. Expected: PASS.
- [ ] **Step 3: Cài đặt, thẻ Nguồn truyện.** Mỗi nguồn: ba ô số (trống là không giới hạn), lỗi nhập hiện tại ô, **Về mặc định**, và khối đề xuất với **Áp dụng**, **Áp dụng và tiếp tục** (khi nguồn dừng), **Bỏ qua**. Tải lại khi có `sources-changed`, không ghi đè ô đang gõ.
- [ ] **Step 4: `SourceBlockedNotice`** ở Thư viện, màn hình truyện (chỉ nguồn của truyện) và Cài đặt; `role="alert"`; nút theo `blockedNotice().actions`; "Tự chỉnh…" mở Cài đặt ở đúng nguồn. `source-ip` hiện thành dòng nhỏ `role="status"`, chỉ giữ dòng mới nhất của mỗi nguồn. Discover: nút Thử lại gọi `retrySource` trước khi tải lại.
- [ ] **Step 5: E2e.** Máy chủ giả đếm theo `req.socket.remoteAddress`: `setLimitPerIp({ calls: 20, retryAfter: 300 } | null)`. Luồng `source-limit`, giới hạn mặc định:
  1. Lưu truyện 40 chương → thông báo dừng; Cài đặt và thông báo cùng ghi `16 lượt/phút`. Đợi 3 giây, số lượt gọi không tăng.
  2. Mở lại app: vẫn dừng, thông báo còn.
  3. `setLimitPerIp(null)`, bấm **Áp dụng và tiếp tục**: `config.json` có `perMinute: 16`; hiện `Đã đạt giới hạn tải`.
  4. Trong Cài đặt đặt 6000 lượt/phút: tải tiếp trong vòng 5 giây, không cần mở lại app, và xong 40 chương (Review Focus 2).
- [ ] **Step 6:** `npm run build:app && npm run build:e2e-tools && node scripts/e2e/flows/source-limit.mjs && npm run test:e2e:flows` (không có màn hình thì `xvfb-run -a`). Expected: mọi dòng `ok`. `git grep N2A_SOURCE_MIN_GAP_MS -- scripts` không ra dòng nào.
- [ ] **Step 7: Commit** `feat(ui): giới hạn, đề xuất và thông báo nguồn bị chặn`.

---

## Phần 2: Proxy

### Task 8: Đọc và ghi danh sách proxy

**Files:**
- Create: `src/core/proxy/{parse,store}.ts`, `src/core/proxy/{parse,store}.test.ts`

**Interfaces:**
- Produces:

```ts
// parse.ts
export type ProxyLine = { id: string; scheme: "http" | "socks5"; host: string; port: number; user: string; pass: string; session: boolean; lineNo: number };
export type BadLine = { lineNo: number; shown: string; why: string }; // shown: no password
export const MAX_PROXIES = 500;
export function parseProxies(text: string): { lines: ProxyLine[]; bad: BadLine[] };
export function withSession(p: ProxyLine, code: string): ProxyLine; // fills {session} in user, pass
export function newSessionCode(): string; // 8 letters and digits
// store.ts
export class ProxyStore {
  constructor(dir: string);
  readonly file: string; // proxies.txt
  read(): { lines: ProxyLine[]; bad: BadLine[] }; // a missing file is an empty list
  add(text: string): Promise<{ added: number; duplicate: number; bad: BadLine[] }>;
  remove(ids: string[]): Promise<void>;
  watch(onChange: () => void): () => void;
}
```

  `id` là `scheme://user@host:port`, không có mật khẩu; cũng là giá trị của `proxy.fixed`.

- [ ] **Step 1: Viết test hỏng.**
  - `1.2.3.4:8080` → `http`; bốn dạng dòng của spec; ký tự mã hoá `%40` trong tài khoản; dòng trống và `#` bỏ qua; CRLF; BOM ở đầu file.
  - Sai, đúng số dòng và lý do: `socks4://…` (`SOCKS4 không được hỗ trợ`), `https://…`, thiếu cổng, cổng 70000, dòng không phải địa chỉ (`xin chào`). Trùng `id` tính một. Dòng 501 vào `bad` (`Quá 500 proxy`).
  - `no password in id, bad lines or error text`, kể cả dòng sai có mật khẩu.
  - `add`, `remove` giữ nguyên ghi chú, dòng sai và thứ tự; file thiếu xuống dòng cuối vẫn đúng. File quyền `0600` trên Linux.
  - `watch` báo khi file bị sửa, bị thay bằng rename, bị xoá, và khi file mới được tạo.
- [ ] **Step 2:** `npx vitest run src/core/proxy`. Expected: FAIL.
- [ ] **Step 3: Cài đặt.** `watch` theo dõi thư mục (`fs.watch`), gộp 200 ms, chỉ báo khi nội dung file thật sự đổi.
- [ ] **Step 4:** Chạy lại và `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(proxy): danh sách proxies.txt`.

### Task 9: Đường hầm và kiểm proxy

**Files:**
- Create: `src/core/proxy/{transport,check}.ts`, test của chúng, `src/core/proxy/fake-proxy.ts` (dùng trong test), `src/core/proxy/fixtures/self-signed.{key,crt}`
- Modify: `package.json`, `package-lock.json`

**Interfaces:**
- Consumes: `ProxyLine` (Task 8), `FaultKind` (Task 3).
- Produces:

```ts
// transport.ts
export type Tunnel = { fetch: typeof fetch; close(): Promise<void> };
export function openTunnel(p: ProxyLine, o?: { connectTimeoutMs?: number }): Tunnel; // default 5000
export function faultKindOf(e: unknown): FaultKind; // of any error thrown by Tunnel.fetch or while reading the body
// check.ts
export type CheckResult =
  | { ok: true; ip: string; country: string; ms: number; at: number }
  | { ok: false; kind: FaultKind | "same-ip" | "bad-answer"; at: number };
export const CHECK_URL = "https://www.cloudflare.com/cdn-cgi/trace";
export function homeIp(o?: { url?: string; fetch?: typeof fetch; signal?: AbortSignal }): Promise<string | null>; // null = offline
/** `offline`: the home check failed, nothing was tested. */
export function checkProxies(lines: ProxyLine[], o: { url?: string; signal?: AbortSignal; onResult: (id: string, r: CheckResult) => void }): Promise<{ offline: boolean }>;
```

- [ ] **Step 1:** `npm install undici@^7.30.2`. Expected: `package.json` có `undici` trong `dependencies`, `npm ls undici` không báo lỗi.
- [ ] **Step 2: Viết test hỏng** với proxy giả tại máy, cho cả HTTP và SOCKS5:
  - Có và không có mật khẩu; trang đích nhận đúng `user-agent` và không có header nào thêm.
  - `each failure makes one connection to the proxy`: từ chối nối → `connect`; `407` hoặc sai mật khẩu SOCKS5 → `auth`; `CONNECT` trả 403 → `connect`; cắt ngay khi nhận `CONNECT` → `connect`; im lặng → `timeout` sau `connectTimeoutMs`.
  - Đứt giữa thân trả lời → `connect`. Chứng chỉ tự ký → `cert`, trang đích không nhận yêu cầu nào.
  - 429 và 403 của trang đích đi qua nguyên vẹn, không thành lỗi. `redirect: "manual"` trả 302 kèm `location`.
  - `no error text contains the password`.
  - `an outside proxy or target is refused under N2A_LOOPBACK_ONLY=1`, không mở socket nào.
  - `checkProxies`: đọc `ip=`, `loc=`; trùng IP nhà → `same-ip`; trang lạ 200 → `bad-answer`; không quá 20 cái một lúc (25 proxy giả chậm); quá 8 giây → `timeout`.
  - `offline: no line is tested and onResult is never called` (Review Focus 5).
- [ ] **Step 3:** `npx vitest run src/core/proxy`. Expected: FAIL.
- [ ] **Step 4: Cài đường hầm.** `new Agent({ connect })` của undici, dùng `fetch` của undici. `connect(opts, cb)` mở socket tới proxy: HTTP bằng `node:http` `request({ method: "CONNECT", agent: false })`, SOCKS5 bằng bắt tay RFC 1928/1929 với tên miền (ATYP 3, để proxy tự phân giải tên). Có socket rồi: trang `https` thì đưa vào `buildConnector()({ ...opts, httpSocket })`, trang `http` thì trả thẳng. Lỗi là một lớp riêng mang `kind`; `faultKindOf` đi theo chuỗi `cause`, mã chứng chỉ (`CERT_*`, `*_SELF_SIGNED_*`, `SELF_SIGNED_*`, `UNABLE_TO_*`, `ERR_TLS_CERT_ALTNAME_INVALID`) là `cert`, `TimeoutError` là `timeout`, còn lại là `connect`. Trước khi mở socket gọi `assertHostAllowed` cho cả proxy và trang đích; `homeIp` mặc định dùng `guardedFetch()`.
- [ ] **Step 5:** Chạy lại và `npm run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(proxy): đường hầm HTTP, SOCKS5 và kiểm proxy`.

### Task 10: Ba chế độ, hàm thuần

**Files:**
- Create: `src/core/proxy/modes.ts`, `src/core/proxy/modes.test.ts`
- Modify: `src/core/sources/config.ts` (nhóm `proxy`), `config.test.ts`

**Interfaces:**
- Produces:

```ts
// config.ts
export type ProxyMode = "fixed" | "sequential" | "perRequest"; // default perRequest
export function proxySettings(env?: Env): { mode: ProxyMode; fixed: string | null };
export function setProxySettings(patch: Partial<{ mode: ProxyMode; fixed: string | null }>, env?: Env): Promise<void>;
// modes.ts; lines in file order
export type ModeLine = { id: string; ip: string; state: "ok" | "unchecked" | "fault"; freeAt: number }; // freeAt: from nextCallAt
export type ModeInput = { mode: ProxyMode; lines: ModeLine[]; fixed: string | null; bound: string | null; last: string | null; now: number };
export type Pick =
  | { kind: "use"; id: string }
  | { kind: "wait"; until: number }
  | { kind: "check" } // nothing usable yet, some lines unchecked
  | { kind: "none"; reason: "empty" | "not-chosen" | "all-fault" };
export function pickLine(i: ModeInput): Pick;
/** The next line after `from` in a circle that is ok and has another exit IP; null when there is none. */
export function nextLine(lines: ModeLine[], from: string | null): string | null;
```

  `last`: dòng nguồn này gọi gần nhất, là con trỏ của Mỗi lượt gọi.

- [ ] **Step 1: Viết test hỏng**, danh sách A, B, C:
  - Cố định: dùng dòng đã chọn; chạm giới hạn → `wait`; lỗi → `none/all-fault`, không sang dòng khác; chưa chọn hoặc dòng đã bị xoá → `not-chosen`.
  - Lần lượt: chưa bám → dòng `ok` đầu tiên; bám B → B; B chạm giới hạn → `wait`, không nhảy; B lỗi → C; C lỗi → A; tất cả lỗi → `all-fault`.
  - Mỗi lượt gọi: `last` A → B → C → A; bỏ qua dòng lỗi và dòng chạm giới hạn; tất cả chạm giới hạn → `wait` tới giờ sớm nhất; tất cả lỗi → `all-fault`.
  - `nextLine` bỏ qua dòng cùng IP ra với dòng vừa lỗi. Danh sách trống → `empty`. Có dòng `unchecked` mà không có dòng dùng được → `check`, kể cả khi các dòng khác đều lỗi.
  - Mỗi chế độ với danh sách 1 dòng.
  - Cấu hình: thiếu hoặc sai `mode` → `perRequest`; `fixed` không bao giờ chứa mật khẩu.
- [ ] **Step 2:** `npx vitest run src/core/proxy/modes.test.ts src/core/sources/config.test.ts`. Expected: FAIL.
- [ ] **Step 3: Cài đặt.** Chạy lại. Expected: PASS.
- [ ] **Step 4: Commit** `feat(proxy): ba chế độ chọn IP`.

### Task 11: Pool

**Files:**
- Create: `src/core/proxy/pool.ts`, `src/core/proxy/pool.test.ts`

**Interfaces:**
- Consumes: Task 5 (`SourceGate`, `FaultRules`, `GateEvent`), Task 8, 9, 10.
- Produces:

```ts
export type ProxyRow = {
  id: string; shown: string; session: boolean; // shown: "http://user:•••@1.2.3.4:8000"
  check: "unchecked" | "checking" | CheckResult;
  faults: { source: string; kind: FaultKind; until: number | null }[];
  sources: string[]; // bound here; [] outside sequential
};
export class ProxyPool implements SourceGate {
  constructor(o: {
    history: SourceHistory; rules: FaultRules; now?: () => number;
    limitOf: (source: string) => SourceLimit; nameOf: (source: string) => string;
    settings: () => { mode: ProxyMode; fixed: string | null }; onEvent: (e: GateEvent) => void;
    openTunnel?: typeof openTunnel; checkProxies?: typeof checkProxies; homeIp?: typeof homeIp; // injected in tests
  });
  setLines(lines: ProxyLine[]): void;
  rows(): ProxyRow[];
  check(ids?: string[]): Promise<{ offline: boolean }>; // no ids: every line
  assign(source: string, id: string): void; // InputError for a dead line or one blocked for this source
  moveOn(source: string): void;
  close(): Promise<void>;
}
```

- [ ] **Step 1: Viết test hỏng**, chạy `PoliteClient` thật với pool, đường hầm và đồng hồ giả:
  - `calls per IP until the stop`, `test.each` với danh sách 1, 2, 3 IP luôn trả 429. Cố định: `A×3`. Lần lượt: `A×3 B×3 C×3`. Mỗi lượt gọi: `A B C A B C A B C`. Sau đó là `SourceLimited`, `retryAt` là giờ sớm nhất, và yêu cầu kế không gọi gì.
  - `perRequest: an IP blocked while the others answer is dropped after 3 calls in all`, qua nhiều yêu cầu.
  - 403 ở vòng đầu thì không có mặt ở vòng sau; 5xx dừng sau 3 lượt, không IP nào lỗi.
  - Lỗi cuối là 403 → `SourceRefused`; mọi dòng không nối được → `SourceNoExit("dead")`; danh sách trống → `"empty"`; Cố định chưa chọn → `"not-chosen"`. Không trường hợp nào gọi `fetch` thẳng.
  - `sequential`: nhảy IP phát `switched` và đổi `rows().sources`; IP hết lỗi thì nguồn không tự quay lại; quay vòng dùng lại A khi A đã hết giờ lỗi; `assign` có hiệu lực từ lượt kế, lượt đang chạy vẫn xong; `moveOn` sang dòng kế.
  - `mode changes`: sang Mỗi lượt gọi rồi về Lần lượt → vẫn bám IP cũ; chưa từng bám → IP vừa gọi gần nhất. Xoá dòng đang bám → dòng kế; xoá dòng Cố định → `not-chosen`.
  - Hai dòng cùng IP ra: đếm chung một giới hạn, cùng lỗi. IP bị nguồn này chặn vẫn dùng được cho nguồn kia; `connect` thì lỗi ở mọi nguồn.
  - 407: không gọi lại dù quá 30 phút; sửa mật khẩu dòng đó thì dùng lại.
  - `{session}`: Lần lượt giữ một mã khi chưa lỗi; mỗi lần thử lại một mã mới; Mỗi lượt gọi đổi mã mỗi lượt; 3 mã lỗi liền → cả dòng lỗi.
  - Mất mạng: `two proxies in a row fail to connect, home is offline → SourceTransient "Mất kết nối mạng", no fault left`; mạng còn thì lỗi giữ nguyên. `the only proxy fails and home is offline → no fault` (Review Focus 5).
  - Kiểm: lần đầu cần proxy thì tự kiểm, bắt đầu gọi ngay khi có dòng đầu tiên đạt; `check` đạt thì bỏ dấu `connect`/`timeout`/`cert`, giữ `limited`/`refused`; hết 30 phút thì kiểm lại trước khi dùng; `offline` không đánh dấu dòng nào.
  - `resumeEarly` khi mọi IP lỗi: dùng IP hết lỗi sớm nhất; khi còn IP dùng được: không đổi gì.
  - `rows() has no password`.
  - `same history, same suggestion in every mode`.
- [ ] **Step 2:** `npx vitest run src/core/proxy/pool.test.ts`. Expected: FAIL.
- [ ] **Step 3: Cài đặt.** `usableIps` là số IP ra khác nhau không lỗi ở trang đó. `Exit.ip` của dòng `{session}` là `phiên <mã>`, `faultKey` là `id`. Thử mạng khi 2 proxy khác nhau liên tiếp không nối được, hoặc khi dòng dùng được cuối cùng sắp bị đánh dấu; nhớ kết quả "có mạng" 30 giây; mất mạng thì gỡ các dấu `connect`/`timeout` vừa tạo trong chuỗi đó. Giữ một đường hầm cho mỗi dòng, đóng khi dòng bị xoá, đổi mã hoặc `close()`.
- [ ] **Step 4:** `npx vitest run src/core && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(proxy): pool đổi IP, đếm lỗi theo IP`.

### Task 12: Nối pool vào app

**Files:**
- Modify: `src/core/sources/gate.ts` (`RoutingGate`), `src/main/{controller,api,index,oplog}.ts`, `src/shared/ipc.ts`, `src/renderer/src/api.ts`
- Test: `gate.test.ts`, `controller.test.ts`, `oplog.test.ts`

**Interfaces:**
- Consumes: Task 6, 8, 11.
- Produces:

```ts
/** Asks `usesProxy` before every call: the pool for a proxied source, home for the rest. */
export class RoutingGate implements SourceGate { constructor(o: { home: SourceGate; pool: SourceGate; usesProxy: (source: string) => boolean }) }
// commands
proxyState(): { mode: ProxyMode; fixed: string | null; rows: ProxyRow[]; bad: BadLine[]; counts: { ready: number; blocked: number; dead: number } }
setSourceProxy(source: string, on: boolean): void
setProxyMode(mode: ProxyMode): void
setFixedProxy(id: string): void
assignSource(source: string, id: string): void
moveSource(source: string): void
addProxies(text: string): { added: number; duplicate: number; bad: BadLine[] }
importProxyFile(): { added: number; duplicate: number; bad: BadLine[] } | null // null: dialog cancelled
openProxyFolder(): void
removeProxies(ids: string[]): void
removeDeadProxies(): number
checkProxies(ids?: string[]): { offline: boolean }
```

- [ ] **Step 1: Viết test hỏng.**
  - `a proxied source never uses the home fetch`: tải truyện có ảnh bìa ở tên miền khác, `robots.txt`, tìm kiếm, `discoverCover`; với danh sách có proxy, trống, và toàn proxy hỏng. `fetch` nhà được gọi 0 lần.
  - Bật hay tắt proxy của nguồn có hiệu lực từ lượt kế. `proxies.txt` đổi khi app đang chạy → `proxyState` đổi.
  - `adding proxies, changing mode or assigning does not restart a stopped source`.
  - `the password is in no command result, event, log line or export`: chạy mọi lệnh trên với mật khẩu `s3cret-pw`, tìm chuỗi đó trong toàn bộ kết quả.
  - Tham số lạ (`mode` sai, `id` không có, nguồn không có) → `InputError`.
  - Log một dòng cho mỗi đợt kiểm: `["info", "proxy.check", { total, ok, offline }]`.
- [ ] **Step 2:** `npx vitest run src/main src/core/sources/gate.test.ts`. Expected: FAIL.
- [ ] **Step 3: Cài đặt.** Một `SourceHistory` và một `FaultRules` dùng chung cho hai gate. `N2A_PROXY_CHECK_URL` chỉ có tác dụng khi `N2A_E2E=1`. Thêm mật khẩu proxy vào `secrets` của `OpLog` trong `index.ts`. Đóng pool khi thoát.
- [ ] **Step 4:** `npx vitest run src && npm run typecheck && npm run build:app`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): nguồn bật proxy tải qua pool`.

### Task 13: Mô phỏng tải hàng nghìn chương

Thay cho việc dò trên trang thật: chạy `PoliteClient`, `ProxyPool`, `SourceHistory` thật với trang giả, proxy giả và đồng hồ giả, không mở socket nào.

**Files:**
- Create: `src/core/proxy/sim/{world,sim-client}.ts`, `src/core/proxy/sim/sim.test.ts`

**Interfaces:**
- Consumes: Task 5, 11.
- Produces:

```ts
export type SiteModel =
  | { kind: "window"; calls: number; windowMs: number; penaltiesMs: number[]; perSource?: boolean } // penalty grows with each block of an IP
  | { kind: "refuse"; status: 403 };
export type SimProxy = { ip: string; ms: number; state: "ok" | "dead" | "slow" | "bad-cert" | "auth"; diesAt?: number };
export type SimResult = { done: number; stopped: Error | null; minutes: number; calls: { at: number; ip: string; status: number | null; retry: boolean }[]; suggestion: Suggestion | null };
export function simulate(o: { site: SiteModel; proxies: SimProxy[]; mode: ProxyMode; limit: SourceLimit; chapters: number; offline?: [from: number, to: number]; seed?: number }): Promise<SimResult>;
```

  Trang giả chuẩn `TRUYENHH`: 20 lượt trong 60 giây, trả lời 300 ms, phạt 60, 120, 240, 480 giây kèm `Retry-After`. Đây là số suy ra từ log của người dùng, chưa phải luật thật của trang. Danh sách giả chuẩn `FREE_LIST`: 40 dòng, 10 sống ra 7 IP khác nhau, 2 sai chứng chỉ, còn lại chết hoặc quá giờ.

- [ ] **Step 1: Viết test hỏng.**

| Kịch bản | Phải thấy |
|---|---|
| 1.000 chương, 15 IP, Mỗi lượt gọi, 15 lượt/phút | Xong, không có 429, không IP nào quá 15 lượt trong 60 giây bất kỳ |
| 300 chương, 1 IP, Cố định, mặc định | Dừng ở lần chặn đầu, đề xuất `perMinute` 16. Áp dụng, hết giờ phạt rồi tiếp tục: xong, không bị chặn thêm |
| 300 chương, 3 IP, Lần lượt, mặc định | Nhảy A, B, C; dùng lại A nếu đã hết phạt, nếu không thì dừng. Không IP nào bị gọi khi còn lỗi |
| Trang chặn theo cả nguồn (`perSource`), 15 IP | Đề xuất có `wholeSource`, dừng, mỗi IP nhận tối đa 3 lượt lỗi |
| `FREE_LIST`, Mỗi lượt gọi, 10 lượt/phút, 300 chương | Xong; mỗi proxy hỏng nhận tối đa 3 lượt gọi trang trong 30 phút |
| Trang trả 403 cho mọi IP, 15 IP | Đúng 15 lượt gọi rồi dừng |
| Mất mạng 30 giây giữa chừng | Dừng "Mất kết nối mạng", không dòng nào bị loại; tiếp tục thì xong |

- [ ] **Step 2: Viết test bất biến**: 200 cấu hình ngẫu nhiên từ `seed` (PRNG nhỏ tự viết, không thêm dependency; lỗi thì in `seed`). Mọi lần chạy đều phải:
  - Không lượt nào qua IP nhà; mỗi trang tối đa một lượt đang chạy.
  - Không gọi IP đang lỗi; không vượt giới hạn, trừ lần thử lại ở phút và giờ.
  - Không có lượt gọi nào sau khi dừng; luôn kết thúc (xong hoặc dừng), không đứng im.
- [ ] **Step 3:** `npx vitest run src/core/proxy/sim`. Expected: FAIL vì chưa có `simulate`.
- [ ] **Step 4: Cài `simulate`.** Hàng sự kiện theo giờ giả, không `setTimeout` thật. Test lộ lỗi của pool hay client thì sửa ở đó, kèm một test nhỏ cạnh file gốc.
- [ ] **Step 5:** Chạy lại và `npm run typecheck`. Expected: PASS, cả file dưới 30 giây.
- [ ] **Step 6: Commit** `test(proxy): mô phỏng tải qua pool với trang và proxy giả`.

### Task 14: Màn hình proxy

**Files:**
- Create: `src/renderer/src/ProxySettings.tsx`
- Modify: `SettingsScreen.tsx` (mục `set-proxy` "Proxy" sau `set-sources`, ô **Dùng proxy** ở mỗi nguồn), `SourceBlockedNotice.tsx` (**Chọn proxy khác**), `view.ts`, `styles.css`
- Test: `view.test.ts`

**Interfaces:**
- Consumes: các lệnh của Task 12, `FAULT_NAME` (Task 6).
- Produces, trong `view.ts`: `proxyRowText(r: ProxyRow, clock): { tone: "ok" | "off" | "busy"; text: string; faults: string[] }`.

- [ ] **Step 1: Viết test hỏng** cho `proxyRowText`: `khả dụng · VN · 0,4 giây`; `không khả dụng · Quá giờ · 10:21`; `đang kiểm…`; `chưa kiểm`; `same-ip` → `không khả dụng · Không đổi được IP`; `bad-answer` → `không khả dụng · Trả lời lạ`; dòng lỗi `truyenhh.com: Gọi quá nhanh (429), dùng lại lúc 10:38`; 407 → `Sai tài khoản proxy (407), sửa dòng này để dùng lại`.
- [ ] **Step 2:** `npx vitest run src/renderer`. Expected: FAIL. Cài hàm, chạy lại. Expected: PASS.
- [ ] **Step 3: Dựng màn hình** theo hình trong mục Màn hình của spec:
  - Ba nút tròn chế độ, câu đếm `24 sẵn sàng · 3 bị chặn · 11 hỏng`, từng dòng với **Kiểm tra** và **Xoá**.
  - Lần lượt: nhãn nguồn có ×, và **+ Nguồn** (nguồn chưa bật proxy hiện mờ). Cố định: nút tròn chọn dòng. Mỗi lượt gọi: không có hai thứ đó. Dòng lỗi hiện ở cả ba chế độ.
  - Ô dán, **Thêm**, **Nạp từ file .txt**, **Mở thư mục**, **Kiểm tra tất cả**, **Xoá proxy hỏng** (hỏi lại, nêu số dòng). Dòng sai được liệt kê kèm số dòng.
  - Danh sách trống: hướng dẫn dạng dòng. Mất mạng khi kiểm: `Mất kết nối mạng, chưa kiểm được proxy nào.`
  - Câu cuối: `Proxy thấy IP của bạn và tên trang bạn mở, không đọc được nội dung.`
- [ ] **Step 4:** `npm run typecheck && npx vitest run src/renderer && npm run build:app`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): quản lý proxy trong Cài đặt`.

### Task 15: E2e proxy và tài liệu

**Files:**
- Create: `scripts/e2e/lib/proxy-server.mjs`
- Modify: `scripts/e2e/flows/source-limit.mjs`, `scripts/e2e/packaged.mjs`; `docs/ROADMAP.md`, `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md`, `AGENTS.md`, `docs/superpowers/specs/2026-12-13-dinh-huong-moi-design.md`, `.claude/skills/them-nguon-truyen/SKILL.md` (nếu nhắc nhịp 1 giây)

**Interfaces:**
- Consumes: `setLimitPerIp` (Task 7), màn hình (Task 14).
- Produces: `startProxies(n): Promise<{ lines: string[]; checkUrl: string; kill(i): void; close(): void }>`. Proxy thứ `i` nối tới trang đích từ địa chỉ `127.0.0.(10+i)` (`localAddress`), nên máy chủ giả thấy mỗi proxy là một IP; trang kiểm trả `ip=<remoteAddress>` và `loc=VN`.

- [ ] **Step 1: Viết các bước e2e:**
  1. Năm proxy, Mỗi lượt gọi, trang chặn sau 20 lượt mỗi IP: 60 chương xong trong dưới một phút, không có thông báo dừng, không lượt nào tới từ `127.0.0.1`.
  2. Lần lượt: gán nguồn sang dòng 2, nhãn chuyển và lượt kế đến từ IP đó; `kill` proxy đó: nhãn sang dòng 3, có dòng báo nhỏ, tải tiếp.
  3. Cố định, mặc định 5 lượt/giây: dừng, thông báo và Cài đặt cùng ghi `16 lượt/phút`, có **Chọn proxy khác**.
  4. Sửa `proxies.txt` bằng tay khi app đang mở: dòng mới hiện ra.
  5. Danh sách 500 dòng giả: gõ dở trong ô dán, danh sách cập nhật, chữ đang gõ còn nguyên.
  6. Mật khẩu của proxy giả không có trong DOM và trong thư mục log.
- [ ] **Step 2:** `npm run build:app && npm run build:e2e-tools`, rồi `xvfb-run -a npm run test:e2e:flows` và `xvfb-run -a npm run test:e2e:packaged`. Expected: PASS; bản đóng gói tải được một chương qua proxy giả (chứng tỏ `undici` có trong gói).
- [ ] **Step 3: Tài liệu.** `nghiep-vu.md`: BR-11 viết lại (giới hạn, bảng lỗi, dừng, không tự chạy lại), BR mới cho đề xuất và cho proxy. `thiet-ke-he-thong.md`: gate, pool, history, đường hầm và lý do không dùng `ProxyAgent`. `ROADMAP.md`: §3 và dòng "Tải dồn dập". Spec định hướng dòng 37 thành: "Vượt khoá, giả mạo user-agent hay trình duyệt. Được đổi IP qua proxy khi người dùng bật cho nguồn đó." `AGENTS.md`: các dòng nguồn truyện, `proxies.txt`, `source-history.json`, biến e2e mới. `git grep -n "minGapMs\|MIN_GAP\|tối thiểu 1 giây"` chỉ còn ra trong `docs/superpowers/`.
- [ ] **Step 4:** `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** `test(e2e): tải qua proxy; docs: giới hạn tải và proxy`.

### Task 16: Script chạy thử, chỉ thử với đồ giả

**Files:**
- Create: `scripts/try-proxy-source.mjs`, `scripts/e2e/flows/try-proxy.mjs`
- Modify: `scripts/e2e/flows/run-all.mjs`

**Interfaces:**
- Consumes: `PoliteClient`, `ProxyPool`, `ProxyStore`, nguồn truyenhh.com, `startProxies` (Task 15).
- Produces, dùng ở kế hoạch chạy thật:

```text
node scripts/try-proxy-source.mjs check --proxies <proxies.txt>
node scripts/try-proxy-source.mjs load  --proxies <proxies.txt> --story <url> [--max 60] [--per-minute 15] [--mode perRequest] --yes
```

- [ ] **Step 1: Viết flow hỏng** `try-proxy.mjs`, với proxy và trang giả:
  - `check`: mỗi dòng một kết quả (id không mật khẩu, IP ra, nước, ms hoặc tên lỗi), cuối cùng là số dòng đạt và **số IP ra khác nhau**. Trang truyện giả nhận 0 lượt.
  - `load` xong 20 chương: mỗi chương in số thứ tự, IP ra, mã HTTP, ms, số ký tự; cuối cùng in số chương, số lượt theo IP, tổng thời gian. Không có mật khẩu, tiêu đề hay nội dung trong đầu ra; không file nào được tạo ngoài thư mục tạm.
  - Trang giả trả 429, rồi lần khác 403: đúng một lượt bị chặn, script dừng, mã thoát 2, in IP và số lượt đã gọi.
  - Thiếu `--yes`: mã thoát 1, in số lượt tối đa sẽ gọi, trang giả nhận 0 lượt. `--max 61` → mã thoát 1.
  - `GITHUB_ACTIONS=true` với địa chỉ truyenhh.com thật → `OutsideBlocked`, mã thoát 1.
- [ ] **Step 2:** `npm run build:e2e-tools && node scripts/e2e/flows/try-proxy.mjs`. Expected: FAIL.
- [ ] **Step 3: Viết script.** Đóng gói phần `core` bằng esbuild vào thư mục tạm, như `build-e2e-tools.mjs`; lịch sử chỉ trong bộ nhớ. Bọc pool bằng một `SourceGate` trả `stop` ngay sau 429 hoặc 403 đầu tiên, nên không có lần thử lại nào.
- [ ] **Step 4:** Chạy lại, rồi `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** `chore(proxy): script chạy thử tải qua proxy`.
- [ ] **Step 6: Ghi vào mục "Cần người kiểm tra" của PR**: các task của [kế hoạch chạy thật](2026-12-31-proxy-nguon-truyen-chay-that.md) chưa làm; chưa có gì được thử với proxy hay trang thật.
