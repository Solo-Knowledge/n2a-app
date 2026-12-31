# Task 13 report: load simulation

Status: DONE. Commit 761d2ed `test(proxy): mô phỏng tải qua pool với trang và proxy giả`.

## Files
- `src/core/proxy/sim/world.ts`: virtual clock + its own sorted event queue (`World.sleep`, `World.drive(p)`: one `setImmediate` to let microtasks run, then the next event; throws on "đứng im" (no event left while pending), > 200k events, > 2 days virtual, or > 10k events at the same instant). Fake site (`SiteModel` window per IP or `perSource`, penalties grow per block, `Retry-After` = remaining penalty in s; `refuse`), fake proxies (`ok`/`dead`/`slow`/`bad-cert`/`auth`, `diesAt` ms after start), offline window, fake `checkProxies` (home check, batches of 20, as long as the slowest line) and `homeIp`. `TRUYENHH`, `FREE_LIST` (40 lines: 10 alive on 7 IPs, 2 bad cert, 14 dead + 14 slow), `prng` (mulberry32). Responses are plain objects (no streams), so everything settles in microtasks.
- `src/core/proxy/sim/sim-client.ts`: `Sim` (real `SourceHistory`, `FaultRules`, `ProxyPool`, `HomeGate`, `RoutingGate` with `usesProxy: () => true`, `PoliteClient` with the world's `now`/`sleep`; two workers on one source; `run()` can be called again after `idle(ms)` and a new `limit`), `simulate(o)` (exact signature of the brief; throws if any inside rule broke). The gate is wrapped to check at each `go`: not home, not after the stop, `history.faultOf(exit.faultKey, host)` is null. The first `stop` aborts the other worker.
- `src/core/proxy/sim/sim.test.ts`: 8 scenario tests + 1 invariant test (200 seeds).

`SimResult.calls[].retry` = the same request already went out through that IP (the case where `nextCallAt` skips minute/hour).

## Measured (virtual time)
| Scenario | Result |
|---|---|
| 1,000 ch, 15 IP, perRequest, 15/min | done 1000, 6.67 min, 1000 calls, 0 × 429, busiest IP 15 / 60 s |
| 300 ch, 1 IP, fixed, default | stop SourceLimited after 20 ch (23 calls, 3 × 429), suggestion perMinute 16; then 16/min after the penalty: done 300 at 18.2 min, no new 429 |
| 300 ch, 3 IP, sequential, default | A, B, C, stop (A still penalised), done 60, 9 × 429, 2 `switched` |
| same, proxies 1.5 s | A, B, C, A, ..., stop at done 120 (4.2 min), 18 × 429 |
| perSource, 15 IP | stop SourceLimited, 45 × 429 = 3 per IP, suggestion perMinute 1 `wholeSource: true` |
| FREE_LIST (one live line dies at 2 min), perRequest, 10/min | done 300 in 4.5 min, 3 connect failures on the dying line, 0 calls on lines that failed the check |
| 403 everywhere, 15 IP | exactly 15 calls, SourceRefused |
| offline 60–90 s, 5 IP, 15/min | stop "mất kết nối mạng" at done 75 (2 failed calls), no fault, every line still checked ok; resume: done 300 |
| 200 random seeds | 65 done, 54 SourceLimited, 54 SourceNoExit, 24 SourceRefused, 3 SourceTransient; 2,796 site calls; longest 120 virtual min; 130 ms real |

Real time: whole sim file ~0.6 s (budget 30 s). Full `npm test`: 105 files, 1790 passed, 1 skipped.

Mutation checks (reverted): making `nextCallAt` ignore minute/hour fails 4 tests (incl. the invariant one); making the pool ignore faults fails 7.

## Pool / client bugs found
None: every scenario and all 200 seeds passed on the first run, so nothing was changed in `pool.ts`, `http.ts` or `gate.ts`.

## Notes / concerns
- TDD order: the test file and `simulate` were written together; the "FAIL first" step was not observed separately.
- perSource suggestion is `perMinute 1` (0.8 × 14 IPs blocked last minute / 15 usable): per IP that is 15/min total, under the site's 20, so it is consistent, but the user sees "1 lượt/phút".
- The PoliteClient's own 30 s call timeout is a real `setTimeout` (set to 10 min in the sim, always cleared); "slow" proxies are simulated by the tunnel throwing a timeout after 30 virtual seconds.
- A dying line that shares its exit IP with a live line would get its fail count reset by the live line's successes (FaultRules counts per faultKey = IP); FREE_LIST's dying line has its own IP, so this case is not covered.
- With one source, "at most one call in flight per site" is enforced by the PoliteClient lane; two workers make the check meaningful.
