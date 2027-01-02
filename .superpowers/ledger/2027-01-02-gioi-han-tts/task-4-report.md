# Task 4 report
Worker: runQueue makes one TtsGate per run (limitFor default readTtsLimit, file ttsHistoryFile()), passes concurrency and beforeCall (before ...o.convert), keyed by eff.provider, flush() in finally. New QueueEvent limit-wait; oplog ignores it. Tests: tts-limit.test.ts (6), oplog.test.ts (1 new). Full suite + typecheck pass.
Concern: the history file is owned by the run that calls runQueue (the worker utilityProcess in the app); no other process builds a TtsGate, so the fixed .tmp name is not contended. Raised concurrency applies when a task ends (limiter admit).
