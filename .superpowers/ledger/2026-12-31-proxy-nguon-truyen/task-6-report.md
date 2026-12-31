# Task 6 report: Dừng nguồn, lệnh, thông báo hệ thống, log

Status: DONE_WITH_CONCERNS
Commit: 69e62e8 `feat(app): lệnh giới hạn và đề xuất, dừng nguồn chờ người dùng`

## What was done

- `src/shared/source-text.ts` (new, renderer-safe, type-only imports from core): `FAULT_NAME`, `ipText` (`home` → "IP nhà", else "IP 1.2.3.4"), `limitText` ("16 lượt/phút", thousands grouped with "."), `suggestionText` (every row of the brief's table; "" when the suggestion is null). Two choices not fixed by the brief:
  - a field already set reads `(đang đặt 50 lượt/giờ)`;
  - "sau N lượt" uses `h` for a perHour suggestion, `m` otherwise.
- `src/shared/ipc.ts`: `BlockView`, `SourceLimitView`, AppEvent `source-ip` and `sources-changed`.
- `src/core/library/source-stop.ts`: `StopKind` adds `broken` (SourceTransient with a status) and `proxy` (SourceNoExit, keeps `retryAt`); SourceBusy stays null.
- `library.ts` `queueDailyChecks`: clears only `network` and `broken`.
- `src/core/sources/test-http.ts`: `testNet(fetch, { limit, limitOf, nameOf, onEvent })` returns `{ http, gate, history }`; `testClient` uses it.
- `src/main/controller.ts`:
  - `ControllerDeps.http` replaced by `net?: (onEvent) => SourceNet` (`SourceNet = { http, gate, history }`), built lazily and rebuilt if a test swaps the factory. The default builds HomeGate + `source-history.json` as before. `limitOf` (DEFAULT_LIMIT fallback) is now a method.
  - `gateEvent`: logs through `gateLogEntry`, emits `source-ip` on `switched` and `sources-changed` on `changed`.
  - Stop tracking: `stops = { lib, set }`. `refreshStops(lib, resume)` runs at the start of `wakeDownloads` (resume = true: a source whose stop disappeared gets `gate.resumeEarly`). After opening/choosing a library and after `queueDailyChecks` it runs with resume = false. So every button that clears a stop (resumeSource, resumeFetch, retryFetch, downloadChapters, and also checkSource/syncSource/retryLocked/... through `reopen`) calls resumeEarly exactly once, and opening another library calls it zero times.
  - A `source-stop` download event marks the source stopped. On the first stop it calls the new dep `sourceStopped(StopNotice)` (with `suggestionText` for non-network kinds), so two stories of one source give one notice.
  - New methods: `blockView`, `ipCount` (1 until the pool), `sourceLimits`, `limitsChanged` (gate.touch + sources-changed), `saveSourceLimit`, `applySuggestion` (re-reads `openSuggestion` and refuses with InputError "Đề xuất vừa đổi, hãy xem lại." unless kind/field/value match what was shown; then saves only that field; `resume` → `resumeSource`), `dismissSuggestion`, `resumeSource`.
  - `sourceLimits` added to READS.
- `src/main/api.ts`:
  - New commands: `sourceLimits`, `setSourceLimit` (patch checked: only the three fields, number|null), `resetSourceLimit`, `applySuggestion`, `dismissSuggestion`, `retrySource` (resumeEarly only).
  - `resumeSource` goes through `c.resumeSource`.
  - `sourceStops` items carry `block`.
- `oplog.ts` `gateLogEntry`: `["warn","source.ip-fault",{source,host,ip,kind,until}]`, `["info","source.switched",{source,from,to,kind}]`. `eventLogEntry` returns null for the two new AppEvents.
- `queue-notify.ts` `sourceStopNotification`: limited/refused/proxy while hidden → title `Đã dừng tải từ <name>`, body = the suggestion, else the stop message.
- `index.ts` wires `sourceStopped` → notify.
- `scripts/e2e/flows/source-stop.mjs`: a 429 is now expected 3 times (one call and two retries), not once.

## Tests (TDD)

- I wrote the tests first:
  - `source-text.test.ts`: the module was missing, so the file failed.
  - `source-stop.test.ts` and `sourced.test.ts`: 2 failed.
  - `oplog.test.ts` and `queue-notify.test.ts`: 4 failed ("not a function").
- Then I implemented each part.
- Controller tests: I re-ran them against the HEAD `controller.ts` and `api.ts` (put back afterwards). 18 discover tests failed: every new one, plus the existing ones that use the new `net` dep. "Opening another library calls resumeEarly zero times" passes on the old code too; it guards against a regression.
- The new controller tests cover:
  - a stopped source makes no call after reopening, after a new day or after a limit change; its chapters stay `chua-tai`; the other source finishes; `resumeSource` goes on (real 429s through HomeGate, and the fault is removed by resumeEarly);
  - config.json is byte-identical after a run that ends in a 429 stop;
  - `test.each` over the 4 continue buttons → resumeEarly called once;
  - opening another library → resumeEarly called 0 times;
  - `retrySource`;
  - `sourceLimits` shows the block after the first 429 while the download is still held;
  - `applySuggestion` saves only the shown field and calls touch;
  - a changed suggestion is refused and config.json stays as it was;
  - `applySuggestion` with resume;
  - dismiss, and `sourceStops.block`;
  - `setSourceLimit`/`resetSourceLimit` call touch and refuse bad input;
  - one notice for 2 stories of one source, a second one after resume, and the ip-fault log line.
- I updated these existing tests:
  - "a new day clears a limited stop" is now two tests: a network stop clears on a new day without resumeEarly, and a limited stop stays;
  - the expected `sourceStops` items now include `block: null`.
- Final run: `npm test` passes, 98 files, 1666 passed and 1 skipped. `npm run typecheck` passes.

## Concerns

1. E2e was not run: the Electron binary is not installed here (`node_modules/electron/dist` is missing). I only changed the 429 count in `source-stop.mjs`. Its other steps should now work, since resumeEarly is wired to "Tiếp tục", but no one has checked. It still sets `N2A_SOURCE_MIN_GAP_MS`; Task 7 replaces that with `fastSources`.
2. `renderer/src/api.ts` needed no change, because the `Api` type flows through. `view.ts` `stopText` falls back to the message for `broken`/`proxy`; Task 7 owns the UI text.
3. The new notice dep is named `sourceStopped`, and its dedup lives in the controller, not in `queue-notify`. A source is notified again only after its stop is cleared and it stops once more.
4. `ipCount` is fixed at 1 until the proxy pool lands (Task 9+). `sourceLimits` lets a config.json that cannot be read fail as a ProcessingError, through `providerCall`.
5. resumeEarly fires only when a stop row disappears. A continue button pressed on a source that has no DB stop but still has a home fault does not call resumeEarly; Discover's "Thử lại" (`retrySource`) covers that case.
6. Docs still need updating for Task 15: the AGENTS.md "Download control" text says a new day clears limited stops.
