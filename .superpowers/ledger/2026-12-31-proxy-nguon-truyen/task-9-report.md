# Task 9 report: Đường hầm và kiểm proxy

Status: DONE_WITH_CONCERNS (small ones, below)
Commit: 9ab679f `feat(proxy): đường hầm HTTP, SOCKS5 và kiểm proxy`

## What

- `undici` added to `dependencies` as `^7.30.2` (npm resolved 7.30.5, which the lockfile now pins; before, 7.30.2 was only an optional dev transitive of electron). `npm ls undici` is clean.
- `src/core/proxy/transport.ts`
  - `openTunnel(p, { connectTimeoutMs = 5000 })` returns `{ fetch, close }`: undici `fetch` with `new Agent({ connect })` (no `ProxyAgent`).
  - `connect` calls `assertHostAllowed` for the proxy and the target before any socket opens.
    - HTTP proxies go through `node:http` `request({ method: "CONNECT", agent: false })`, with `Proxy-Authorization: Basic` only when there is a login.
    - SOCKS5 uses the RFC 1928/1929 handshake with ATYP 3 (domain).
    - Both are bounded by one timer of `connectTimeoutMs`.
    - Once the tunnel is open, an `https` target goes through `buildConnector({ timeout })({ ...opts, httpSocket })`, with Node's default certificate checks; nothing is turned off. An `http` target gets the raw socket.
    - CONNECT is used for http targets too, so no proxy header can reach the site.
  - `TunnelError` (`kind` plus `faultKind` for the existing `sources/http.ts` check). Its messages are Vietnamese and never hold the password.
  - `close()` cancels handshakes still running and calls `agent.destroy()`.
  - `faultKindOf` follows the `cause` chain (8 deep):
    - `TunnelError` gives its own kind.
    - Certificate codes give `cert`.
    - `TimeoutError` gives `timeout`, and so do `UND_ERR_CONNECT_TIMEOUT`, `UND_ERR_HEADERS_TIMEOUT` and `UND_ERR_BODY_TIMEOUT`.
    - Anything else gives `connect`.
- `src/core/proxy/check.ts`
  - Exports `CHECK_URL`, `CHECK_TIMEOUT_MS = 8000`, `CHECK_AT_ONCE = 20`, `homeIp` and `checkProxies`.
  - `homeIp` uses `guardedFetch()` by default and returns `null` for no answer, a non-200 or a non-trace page. It throws only when its signal aborts.
  - `checkProxies` checks the home IP first; when that fails it returns `{ offline: true }` with no tunnel opened and no `onResult` call.
  - It then runs 20 workers, each with an 8 s limit, reading `ip=` and `loc=`. Results are `same-ip`, `bad-answer` or `faultKindOf`.
  - Review Focus 5, mid-run: a `connect`, `timeout` or `bad-answer` result is reported only after home still answers. The home re-check is shared by lines that started before it. If home is gone, the run returns `offline: true`, does not report that line, and stops the rest. Results already reported (passes, or failures confirmed while home was up) stay.
  - It rejects with an `AbortError` when the caller's signal aborts.
- `src/core/proxy/fake-proxy.ts` (test helper, in `src` so `sim/` can reuse it later)
  - An HTTP or SOCKS5 proxy on 127.0.0.1 with behaviours `ok`, `deny`, `cut` and `silent`, an optional login, `delayMs`, a `route` that maps the target to a local port (each proxy gets its own "exit"), and a shared `Meter` for concurrency.
  - It counts `connections` and `asked`, and offers `line()` and `closedPort()`.
  - It only ever connects to 127.0.0.1.
- `src/core/proxy/fixtures/self-signed.{key,crt}`: made with openssl. The certificate has SAN `localhost` and `127.0.0.1` and lasts 100 years.

## Tests (TDD)

- RED: both test files first failed with "Cannot find module ./transport" and "./check".
- GREEN: `npx vitest run src/core/proxy` gives 46 passed and was stable over 3 runs.
- Mutation checks:
  - Removing the proxy `assertHostAllowed` makes the two "outside refused" tests fail.
  - Breaking the CONNECT success path makes 6 tests fail.
  - Disabling the mid-run home re-check makes the network-drop test fail.
- transport.test.ts runs every test below for both http and socks5:
  - Without a login: the target sees the same header names as a direct undici fetch, and the `user-agent` arrives as sent.
  - With a login: nothing `proxy-*` and no password reaches the target.
  - The target's 429 (with `retry-after`), 403 and `redirect: "manual"` 302 + `location` come back as plain answers.
  - One connection per failure:
    - refused → `connect`
    - wrong or missing login (407 / SOCKS 0x01 / 0xFF) → `auth`
    - 403 / SOCKS reply 2 → `connect`
    - cut → `connect`
    - silent → `timeout` after about 300 ms
  - A body cut in the middle → `connect`.
  - A self-signed https target → `cert`, and the target gets 0 requests.
  - The https success path works when the machine trusts the certificate (`tls.setDefaultCACertificates` in the test only, then restored).
  - No error text (message, name, code, stack, own props along the cause chain) holds the password.
  - With `N2A_LOOPBACK_ONLY=1` an outside proxy or target fails with `OutsideBlocked`, no `Socket.connect` call happens, and the proxy sees 0 connections.
  - A separate unit test covers `faultKindOf` on its own.
- check.test.ts:
  - The constants.
  - `homeIp`: ok, unreachable, strange page, 500, and an injected fetch with the default URL.
  - `ip=` / `loc=` reading, `same-ip`, `bad-answer`.
  - `auth` and `connect` are kept.
  - 25 slow proxies: the meter's max is exactly 20, and all pass.
  - `timeout` (with `timeoutMs: 300`).
  - Offline: no line tested, `onResult` never called, the proxy has 0 connections.
  - The network drops mid-run: the failed line is not reported and the run returns offline.
  - Abort: nothing is reported.
- Full run: `npm run typecheck` passes; `npm test` gives 102 files, 1722 passed and 1 skipped.

## Concerns

1. `checkProxies` and `homeIp` have an extra optional `timeoutMs` (default 8000) so the timeout test does not wait 8 real seconds. The 8 s default is asserted through `CHECK_TIMEOUT_MS`. This adds to the interface in the brief; nothing in it changes.
2. Mid-run offline goes beyond the brief's doc comment ("the home check failed, nothing was tested"). `offline: true` can now also come after some lines were reported. The JSDoc says so. Task 11 / the UI text ("Mất kết nối mạng, chưa kiểm được proxy nào.") may want to say "chưa kiểm xong" when some results exist.
3. A private key (`self-signed.key`, test only) is committed. A secret scanner may flag it.
4. The whole-call 30 s limit is not in `transport.ts`. It belongs to the caller's signal (PoliteClient `timeoutMs`). The tunnel bounds only the proxy handshake (5 s) and the TLS handshake (`buildConnector` timeout, same value).
5. `Tunnel.fetch` returns undici's `Response` class, not the global one. It is typed as `typeof fetch`, so code using `instanceof Response` would be wrong.
6. Aborting a request does not cancel a proxy handshake still running: that runs until its 5 s timer or until `close()`.
7. undici is 7.30.5, not the 7.30.2 the plan measured `ProxyAgent` with. That does not matter here, since `ProxyAgent` is not used.

## Fix after review (Review Focus 5)

Commit: `fix(proxy): kiểm lại mạng nhà sau mỗi lần proxy hỏng, không dùng kết quả cũ`

- **Bug:** a failed line reused a home re-check that had started after the line's start, not after its failure. So an "online" answer given before the Wi-Fi dropped could confirm timeouts that happened later.
- **Fix:** `stillOnline(endedAt)` reuses a re-check only if `recheck.startedAt >= endedAt`. `endedAt` is when the answer or the failure came, taken before `tunnel.close()`. Otherwise it starts a fresh re-check. Lines that fail before a re-check starts still share it.
- `cert` now also triggers the home re-check, so `NETWORK_LIKE` = connect, timeout, cert, bad-answer.
- Start, end and `ms` now use `performance.now()`, which is monotonic. `at` stays `Date.now()` because it is a wall-clock timestamp for the UI.
- **New test:** "a home re-check made before a line failed is not reused for it".
  - Setup: one fast refused proxy plus 3 slow proxies (2 s delay, `timeoutMs` 400). The home page answers the start and the first re-check, then dies.
  - Result: `offline: true`; the fast failure is reported as `connect` (confirmed while home was up); the slow lines are not reported.
  - With the old reuse rule this test fails (checked by mutation).
- **Runs:** `npx vitest run src/core/proxy` gives 47 passed, 3 runs in a row. `npm run typecheck` passes.
- **Leftover:** lines that fail one right after another may each start their own re-check, so there are more home calls, about one per line that fails after the last re-check started. This is bounded by the 20 workers. The test asserts at least 3 home calls, not an exact count.
