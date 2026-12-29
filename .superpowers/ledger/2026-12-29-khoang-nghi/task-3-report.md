# Task 3 report
Status: DONE. Added src/core/providers/pauses.ts (read/save/default), removeCustomProvider drops `pauses.<id>` in the same write, worker `pausesFor` (default readPauses) read per chapter by eff.provider, IPC `pauses`/`savePauses` (TTS ids only; `pauses` in READS). Tests: pauses.test.ts, jobs.test.ts, controller.test.ts. Typecheck clean; full vitest 1249 passed.
