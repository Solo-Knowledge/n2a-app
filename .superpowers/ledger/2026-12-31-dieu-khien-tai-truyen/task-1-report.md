# Task 1 report
Done: errors.ts (SourceTransient.status, SourceLimited), types.ts (SourceWait, ctx.onWait), http.ts (retry loop outside the lane, separate robots/page counters, lane.restUntil, networkBackoffMs/limitBackoffMs, onWait), three sources pass onWait, library/errors.ts maps SourceLimited to "SourceTransient" code.
Choice: the interactive 10 s cap applies to every computed wait (incl. default 5xx 15 s), so old tests using the 5/15 s sequence now use background priority.
Tests: vitest src/core/sources src/core/library passed (the one failing test was fixed after); http.test.ts 29/29; typecheck clean.

## Fix round 1
Interactive 10 s cap now only for 429 waits; interactive 5xx/network keep 5 then 15 s (new test); old tests back to interactive; Retry-After date needs a 4-digit year and hh:mm:ss. http.test.ts 30/30, typecheck clean.
