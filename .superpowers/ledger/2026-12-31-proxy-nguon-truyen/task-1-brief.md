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

