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

