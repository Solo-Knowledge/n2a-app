# Task 11 report: Pool

Status: DONE_WITH_CONCERNS
Commit: 7c7c40e `feat(proxy): pool đổi IP, đếm lỗi theo IP`

## What was done

- `src/core/proxy/pool.ts` (new): `ProxyRow`, `ProxyPool implements SourceGate`, with the constructor, methods and types from the brief.
  - **Lines:** each line keeps its check state, the exit IP from its last passed check (`lastIp`), a `stale` flag (set after a connect/timeout/cert fault, so the line is checked again once the fault ends), its `{session}` code, and one tunnel.
    - The tunnel is ref-counted. It is closed when the line is removed, when its password or session code changes, or on `close()`. If calls are still running on it, it waits until they end.
  - **Fault keys:** `faultKey` is the exit IP. For a `{session}` line it is the line id, and its `Exit.ip` is `phiên <mã>`. Lines that share an exit IP therefore share the limit count and the faults.
  - **Line state** for `modes.ts`:
    - `fault`: a running fault for that host, or a failed check less than 30 minutes old (a 407 lasts until the line is edited).
    - `unchecked`: never checked, checking, a failed check whose 30 minutes are over, or a stale line whose network fault has ended.
    - `ok`: anything else.
    - `freeAt` is `nextCallAt` on the history of that exit IP. A `{session}` line with no kept code has `freeAt` = now.
  - **`next()`:**
    - It first returns any pending "offline" stop for the host.
    - It starts an automatic check of the lines that need one. No new automatic check starts while one is running, or within 30 s after a check found the network down.
    - It then calls `pickLine`. In sequential mode, `bound` is the stored binding, or else the line the source used last. A kept binding whose line is still being checked waits for the check.
    - What `pickLine` returns maps as follows:
      - `none` + `empty` or `not-chosen` → `SourceNoExit(reason)`.
      - `all-fault` → the error of the most recent fault among the candidate lines (only the fixed line in fixed mode): `refused` → `SourceRefused`, `limited` → `SourceLimited`, otherwise → `SourceNoExit("dead")`. `retryAt` is the soonest time a line becomes usable again.
      - `check` → `wait checking` while a check runs, otherwise `SourceTransient(…, "mất kết nối mạng")`.
      - `wait` → `wait limit`.
    - In sequential mode, a change of line updates the binding and emits `switched` (from/to exit IPs, the fault kind) plus `changed`.
    - The exit's fetch wraps the tunnel fetch. A thrown error carries `faultKind` from `transport.faultKindOf`, so a 407 reaches `http.ts` as `auth` even though undici wraps it in `TypeError("fetch failed")`. The new error's message names no login.
  - **`report()`:**
    - It calls `FaultRules.apply` with `usableIps`, the number of distinct exit IPs that are ok for that host.
    - It drops the `{session}` code after a failure, a 429 or a 401/403.
    - It marks lines stale after a network fault.
    - **Network test:** connect/timeout failures with no site answer in between form a chain. Home is tested when the chain holds 2 different lines, or when this failure just made the last usable line faulty. An "online" answer is trusted for 30 s. If home is offline, the faults made in the chain are removed (`rules.removeFault`), their counts are reset (`rules.forget`), and the next ask for that host stops with `SourceTransient` "mất kết nối mạng".
  - **`check(ids?)`:**
    - It marks the lines `checking` and calls `checkProxies`. A `{session}` line is checked with a fresh code.
    - A passed check records the exit IP and removes connect/timeout/cert faults. It keeps limited/refused.
    - A failed check keeps the line out for 30 minutes (a 407 until the line is edited).
    - Lines that got no result (offline, closed) go back to their previous state. An offline result also blocks automatic checks for 30 s.
  - **`setLines()`:**
    - A new line starts unchecked.
    - A changed password removes that line's `auth` faults, resets its check and closes its tunnel.
    - A removed line has its tunnel closed, and its bound sources move to the next surviving line in the old order.
  - **`assign`** throws `InputError` for an unknown line, a dead line (failed check or a fault on every site), or a line blocked for that source.
  - **`moveOn`** binds the source to `nextLine`.
  - **`resumeEarly`** does nothing while some candidate line is usable or unchecked. Otherwise it frees the line whose faults end soonest; a failed check goes back to unchecked.
  - **`rows()`** shows `shown` as `scheme://user:•••@host:port`, the check, the faults on the line's key, and the bound sources in sequential mode only.
- `src/core/sources/history.ts`: new `boundAll()` method (used by `rows()` and by line removal), with a line in `history.test.ts`.

## Tests

`src/core/proxy/pool.test.ts` has 37 tests. They run the real `PoliteClient` with the pool, fake tunnels, fake checks, a fake home test and a fake clock. The 407 test uses a real `openTunnel` with `startFakeProxy` and a loopback site.

- **Calls per IP until the stop:** `test.each` over the 3 modes × 1, 2 and 3 IPs, with the exact call sequences from the brief. The stop is `SourceLimited` with the soonest `retryAt` (B's, for 3 IPs), and the next request makes no call.
- **perRequest:** the blocked IP is dropped after 3 calls across requests; a 403 is gone from later rounds; 5xx gives 3 calls and no fault.
- **Stop errors:** `SourceRefused` (ip C) when the last failure is a 403; `SourceNoExit` `dead`, `empty` and `not-chosen`. A spy on global `fetch` is never called.
- **sequential:** `switched` and `rows().sources`, no automatic return to a freed IP, reuse of A around the circle, `assign` while a call is running, the `assign` refusals, `moveOn`.
- **Mode changes:** the binding is kept across a switch to perRequest and back; with no binding, the last IP is used; removing the bound line moves to the next one; removing the fixed line gives `not-chosen`.
- **Shared exit IP:** one count and one fault; a block by one source does not affect another, but a connect fault blocks every source.
- **407:** no new proxy connection even after 31 minutes; fixing the password brings the line back; `rows()` has no password.
- **`{session}`:** the code is kept while it works, each retry takes a new code, 3 failing codes fault the line, and perRequest takes a new code every call.
- **Network down:** the two-proxy case and the one-proxy case leave no fault. When the network is up, the faults are kept and home is asked only once.
- **Checks:** the automatic check starts on first need and calls go out as soon as A passes while B and C are still checking; a passed check removes the network marks and keeps limited/refused; a line is checked again after its 30-minute fault; an offline check marks nothing and the next request stops instead of looping.
- **`resumeEarly`**, **`rows()` has no password**, and **same history, same suggestion in every mode** (perMinute 16 with m = h = 20).

Every test passed on the first run once the code was written. To check that the tests catch errors, I broke the code on purpose four times, and the expected tests failed each time:

1. Not removing chain faults when offline.
2. Never recording `lastIp`.
3. Not removing `auth` faults when the password changes.
4. Not wrapping `faultKind` on the exit fetch.

Runs:
- `npx vitest run src/core/proxy/pool.test.ts`: 37 passed.
- Full `npm test`: 104 files, 1767 passed and 1 skipped.
- `npm run typecheck`: passes.

## Concerns

1. A 401/403 on a `{session}` line faults the whole line at once (24 h), because `FaultRules` makes a `refused` fault immediately on the line-id key. The spec's "3 failing codes fault the line" therefore only holds for 429 and network errors.
2. `setLines` does not start a check by itself. The spec says lines are checked "khi danh sách thay đổi", so the caller (controller, Task 12/13) should call `pool.check(newIds)`. New lines are also checked automatically the next time a source needs a proxy.
3. Faults are keyed by exit IP, so a 407 or a connect fault on one line also blocks the other lines that share its exit IP. That matches "cùng lỗi" in the brief, but a credential problem is per line. A 407 from a check is held on the line itself, not on the IP.
4. When the automatic check finds the network down, requests stop with "mất kết nối mạng" for 30 s instead of waiting. Without this they would loop on checks.
5. The network chain is shared by the whole pool, not kept per host. An "offline" stop is set only for the host whose failure set off the home test.
6. The network-test chain counts only connect/timeout failures, not cert, as the brief says.
7. If `http.ts` throws without calling `report` (an `InputError` from reading the body), the tunnel's user count is not decremented. That tunnel then closes only on `close()`, so the leak is bounded.

## Fix round (coordinator review)

- Commit: see `git log` ("fix(proxy): mọi lối ra đã cấp đều được báo lại, lượt bị cắt không tính lỗi").
- Concern 6 is fixed in `http.ts`:
  - The abort check now runs before `gate.next()`. Before, it ran after an exit had been handed out, and that exit was never reported.
  - An unexpected error from the exchange (an `InputError` while reading) now reports `{aborted: true}` before it is rethrown.
  - `SourceGate.report` now says in its doc comment that it is called exactly once for every `go` exit.
- `onCheck` now computes the old key and the new key explicitly; the second `keys.add` is gone.
- New tests:
  - A call cut by the user's Stop leaves no fault, no chain entry (no home test) and no count: afterwards B takes two 429s and still answers. Its tunnel is freed at once.
  - A body refused for its size frees the tunnel.
  - Breaking the code on purpose shows the tests catch it: removing `users--` makes 4 tests fail.
  - The new `{aborted}` report path for an `InputError` thrown while reading cannot be reached through the public API today (`getBytes` returns its refusals instead of throwing), so no test covers it.
- Runs: typecheck passes; `npm test` gives 1769 passed and 1 skipped.
