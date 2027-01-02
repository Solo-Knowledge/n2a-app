# Task 2 report
Added src/core/providers/rate-gate.ts (TtsGate, ttsHistoryFile) and rate-gate.test.ts (22 tests).
Design: per-provider promise-chain queue; aborted in-line waiter hands its turn on only after the one ahead finishes; head sleeps in <=1s slices (re-reads limit each slice); nextCallAt called with retry=false, ignores future calls (clock set back); history kept 60 min, written via tmp+rename, unref'd timer, errors swallowed.
Tests: typecheck ok, full vitest 1854 passed.
