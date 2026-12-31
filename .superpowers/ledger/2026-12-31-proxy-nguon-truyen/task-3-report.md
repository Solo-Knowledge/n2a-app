# Task 3 report
Added history.ts (SourceHistory, HOME_IP, Fault, BlockRecord), history.test.ts (8 tests), suggest.ts (Suggestion type only).
Design: last 60 min of calls kept singly (failed ones stored as negative numbers); older ok calls folded to per-minute counts (24 h); blocked minutes per (host, ip); block events for crowd (early = h <= 3 within 10 min). Writes: temp file + rename, chained, debounced by saveDelayMs; addFault/setBlock/setBound/removeFault/dismissBlock write at once; write errors swallowed.
TDD: honest note: implementation and tests were written together; first run was red only because of mistakes in my test expectations (fixed after checking the semantics), not a separate red-first step.
Tests: history 8 pass; full npm test 1596 pass; typecheck clean. Size test: 259,200 calls file < 1 MB.
Concerns: calls() uses the injected now(); recordCall folds relative to its `at`. facts/otherBestHour consider only 24 h before `at`. faults() hides expired ones.
