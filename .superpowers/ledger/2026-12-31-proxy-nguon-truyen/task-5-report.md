# Task 5 report: Client hỏi gate trước mỗi lượt gọi

Status: DONE_WITH_CONCERNS
Commit: d3bcf72 `feat(sources): tải theo giới hạn của nguồn, thử lại ngay 2 lần rồi dừng`

## What was done

- `src/core/sources/gate.ts` (new): `GateQuery`, `Exit`, `GateStep`, `CallResult`, `GateEvent`, `SourceGate`, `FaultRules`, `HomeGate`, as in the brief.
  - `FaultRules.apply` records every call (aborted calls too, `ok` = 2xx/3xx/404) and counts failures in a row per `(faultKey, host)`. 429 adds one; at 3 it makes a `limited` fault on that host until `retryAt`, or for 10 minutes when there is none. 401/403 give a `refused` fault on that host for 24 h at once. connect/timeout count toward 3 and give a 30-minute fault on every host; cert does that at once. `auth` gives a fault with `until: null`. Only a `faultKey` other than `HOME_IP` gets network faults. Any other status, 404 included, resets the count. 5xx and aborted calls leave it as it is. The block record (`suggest(...)`, `m`/`h` from `facts`, which count only ok calls) is made when the count goes from 0 to 1 on a 429, and on every 401/403. Events: `ip-fault`, `changed`.
  - Extra public method `FaultRules.removeFault(f)`: removes the fault, calls `forget`, and emits `changed`. It is used by `HomeGate.resumeEarly`.
  - `HomeGate`: one exit, `{ ip: "home", faultKey: "home", fetch }`, with `guardedFetch()` by default. `next()` returns `stop` while the home IP has a fault (`SourceLimited(name, until, ip)` or `SourceRefused(name, "HTTP <status from block record>", ip)`). Otherwise it uses `nextCallAt(limitOf(source), history.calls(host, home), now, retry = tried.has(home))`, and `wait` means `{ why: "limit", until }`. Home network errors never make a fault. Instead, after 3 in a row on one host (cert at once), the next `next()` for that host returns `stop` once with `SourceTransient`, so the home IP is never marked faulty when the network drops. `resumeEarly(source)` drops the home fault of that source that ends soonest, then calls `touch()`. `changed()` and `touch()` use one shared promise.
- `src/core/sources/http.ts` rewritten to follow the brief's loop. The options no longer have `minGapMs`, `networkBackoffMs`, `limitBackoffMs`, `fetch` or `sourceName`; they now take `gate` and `nameOf`. `restUntil`, `lastEnd` and `Retry` are gone. `forSource(id): SourceHttp`; `getText` and `getBytes` are now private behind it.
  - `call()` is used for robots.txt and for every redirect hop: it asks the gate, makes the call, and reports the result. After 429, 401/403 or a failed call it loops. The third 5xx throws `SourceTransient(status)`. A user abort reports `{aborted}` and throws `AbortError`.
  - `waitStep`: a wait of 1 s or less sleeps while holding the lane. A longer wait releases the lane. An interactive request that would wait more than 10 s for a limit, or is still waiting on the proxy check after 10 s, gets `SourceBusy`. Otherwise `onWait` is called, and the request sleeps until the wait ends or until `gate.changed()` fires, whichever comes first. An abort cuts the sleep.
  - `faultKindOf(e)`: an error's own `faultKind` is used first (so the proxy transport in Task 9 can tag 407 as `auth`). Otherwise a cert code in the `cause` chain means `cert`, and anything else is `connect`. Our own timer firing gives `timeout`.
  - `retryAt` for a 429 is `now` plus `Retry-After` (seconds or an HTTP date), or `now` + 10 minutes when the header is missing. The client never waits for it.
- `errors.ts`: `SourceLimited` and `SourceRefused` have a new `ip: string | null` field, and there are two new classes, `SourceBusy` and `SourceNoExit`. All messages are in Vietnamese.
- `types.ts`: `SourceWait = { why: "limit"; until } | { why: "checking" }`, and `SourceCtx.http` is now `SourceHttp`.
- `downloads.ts`: `RunOptions.http` is now `Pick<PoliteClient, "forSource">`, and each piece of work gets `ctx.http = o.http.forSource(w.source)`. `chapter-fetch.ts`: the `DownloadEvent` `wait` is now `{ type: "wait"; slug; wait: SourceWait }`.
- `api.ts`: `ctxOf(s)` uses `forSource(s.id)`. `knownCovers` is now a `Map<url, sourceId>`, so `discoverCover` counts each fetch under the source that gave the address, or under the source that owns it.
- `controller.ts`: `http()` builds `SourceHistory` (`<configDir>/source-history.json`), `FaultRules`, `HomeGate` and `PoliteClient`. `limitOf` falls back to `DEFAULT_LIMIT` when `config.json` cannot be read. The `N2A_SOURCE_MIN_GAP_MS` code is removed. `shutdown()` calls `flush()` on the history. The `wait` progress now stores the `SourceWait`. Gate events go to a private no-op, `gateEvent`, which Task 6 will wire up.
- Changes needed for the code to compile:
  - `shared/ipc.ts`: `DownloadStatus.wait` uses the new type.
  - `oplog.ts`: the wait log line is now `{ slug, why, until }`.
  - `view.ts`: the wait line now reads `Đã đạt giới hạn tải, tiếp tục lúc HH:MM` or `Đang kiểm proxy…`, which is the Task 7 text. `waitNote` and `JobsScreen` use the same text in lowercase.
- `src/core/sources/test-http.ts` (new, used only by tests) has four helpers:
  - `testClient(fetch, { limit?, userAgent? })`
  - `testHttp(fetch)`, where all three limit fields are `null`
  - `networkTestHttp(source)`: the guarded fetch at 1 call/s, used by the three `*.network.test.ts` files
  - `unusedClient`, for tests whose fake sources never call `http`

## Tests (TDD)

- I wrote `gate.test.ts` (15 tests) and the new `http.test.ts` first. They failed to run because `./gate` did not exist yet. After the code was written, one gate test still failed: the test used the default per-second limit with calls made at the same instant, so `next()` returned `wait` instead of `go`. I fixed the test by setting `NO_LIMIT`, and all 51 tests then passed.
- `http.test.ts` covers every case in the brief, with a real `HomeGate` and `SourceHistory` and a fake clock:
  - 429 three times, 200 ms apart, with a total sleep under 1 s; `retryAt` comes from Retry-After or is +600 000 ms; the HTTP-date form is handled
  - the sequence 429, 429, 200, 429, 429, 200 makes no fault
  - two requests add up to a fault, with an abort in between
  - 403 and 401 each make one call and give a fault for 24 h
  - 503 gives 3 calls, then SourceTransient with status 503 and no fault
  - robots.txt disallow and a login redirect each make one call and no fault
  - 404 resets the count
  - home network error: 3 calls, no fault; the next request tries again
  - a timeout 3 times gives SourceTransient
  - after a fault the next request makes no call, but another host still works
  - the IP is used again once the fault ends; `resumeEarly` lets it through before that
  - the block record is made at the first 429 (`m=4`, `h=4`, so the suggestion is perMinute 3)
  - aborted calls are in the history but never make a fault (Review Focus 1)
  - `perMinute: 2`: the third call waits until second 60 and `onWait` gets `{why:"limit"}`; another host's interactive request runs meanwhile, and a same-host interactive request gets `SourceBusy` and makes no call
  - raising the limit and calling `touch()` wakes a waiting request at once (Review Focus 2)
  - a wait of 1 s or less keeps the lane
  - robots.txt, redirect hops and a cover on another host are counted, all under the limit of source "a"
  - the earlier tests, rewritten for the new rules: User-Agent, robots.txt TTL, ignoreRobots, the queue and its priorities, and the `getBytes` size limits
- I rewrote the old tests that expected 5/15/30/60 s waits and Retry-After waits for the new rules. Updated tests: `downloads.test.ts`, `controller.test.ts`, `oplog.test.ts`, `view.test.ts`. The source and library tests now use `testHttp`/`unusedClient`.
- Final run: `npm test` gives 97 files, 1631 passed and 1 skipped. `npm run typecheck` passes. `git grep "minGapMs\|N2A_SOURCE_MIN_GAP_MS" -- src` finds nothing. After those runs I added only the `DEFAULT_LIMIT` fallback to the controller, then ran `controller.test.ts` again (134 passed) and typecheck again (passes).

## Concerns

1. E2e was not run. The scripts still set `N2A_SOURCE_MIN_GAP_MS` (Task 7 is meant to replace it with `fastSources`), so the e2e flows now run at the default 5 calls/s, which is slower.
   - `scripts/e2e/flows/source-stop.mjs` probably fails now. Its 429s come with Retry-After, and the home fault now outlives "Tiếp tục" because `resumeEarly` is not yet called by `resumeSource`/`resumeFetch`/…, which is Task 6's work.
   - The fault is also kept in `source-history.json` across restarts.
2. `view.ts`, `ipc.ts` and `oplog.ts` had to change now so the code compiles. The text I used comes from the Task 7 table, so Task 7 may only need to check it.
3. Docs are out of date, which Task 15 should fix: the "Download control" paragraph and the `N2A_SOURCE_MIN_GAP_MS` line in AGENTS.md, BR-11 in `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md` (http.ts row and App line), and the PoliteClient line in `docs/ROADMAP.md`.
4. Home network errors are handled inside `HomeGate`: it counts 3 in a row per host and then returns `stop` once. The brief's loop says "failed → loop" and leaves the rest to the gate. The client does not count network errors itself; that is the gate's job.
5. Lanes: a request keeps its host's lane while it retries and for waits of 1 s or less. It releases the lane only for longer waits, so an interactive request cannot get in between two retries. Those retries are about 200 ms apart.
6. Other statuses (4xx other than 401/403/404/429) still give `SourceRefused("HTTP n")` with `ip: null`. They reset the count but are recorded as not ok.

## Fix after review (Important: endless 429 loop)

- Cause: `Retry-After: 0`, or an HTTP date that has already passed, gave a `retryAt` at or before `now`. The fault then ended at once (`faultOf` needs `until > now`), so `next()` went on returning `go` and the request kept getting 429 forever.
- Fix: the code that reads Retry-After in `http.ts` (`retryAt`) now ignores a value of 0 or less and uses `now + 10 min` instead. In `gate.ts`, `FaultRules.apply` now only uses `r.retryAt` when it is still ahead of `now`; otherwise it also uses `now + 10 min`.
- Minor fix: `call()` now checks the signal before setting `startedAt`. A request aborted before its fetch goes out is no longer reported as `{aborted}` and does not reach the history.
- Tests:
  - `http.test.ts`, "Retry-After 0 or a past HTTP date…": both cases make exactly 3 calls, then `SourceLimited`, with `retryAt` and the fault ending 10 min later. The next request makes no call.
  - `gate.test.ts`, "a retryAt already past counts as absent".
  - On the old code the gate test failed and the http test looped until it was killed. That confirms the bug.
- Runs: `src/core/sources` + `downloads.test.ts` 222 passed; `src/main` + `src/core/library` all passed; typecheck passes.
- Commit: see `git log` (`fix(sources): Retry-After 0 hoặc giờ đã qua tính như không có (10 phút)`).
