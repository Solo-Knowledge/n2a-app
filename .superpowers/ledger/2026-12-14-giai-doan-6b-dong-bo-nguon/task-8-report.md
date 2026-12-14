# Task 8 report
- controller.ts: DUE_SCAN_MS (10 min) scan via lib.flagDueChecks in tick (once per library, then every interval); progress/DownloadStatus carry phase check|sync with page/pages, done/total; isDownloading(slug); "changed" emitted on check-done/check-error/sync-done.
- api.ts: checkSource, previewSync (READ), syncSource, stopSourceWork, setSourceOptions, markNewSeen, resolveConflict (source via tracked+takeFromSource, interactive ctx), retryLocked, restoreRemoved; input validation (optRange).
- queue-notify.ts: sourceCheckNotification; index.ts batches check-done over 60 s.
- library.ts: flagDueChecks uses CHECK_INTERVAL_MS.
- preload/renderer api: generic invoke, no change needed.
- Tests: 5 controller tests + 3 notify tests; full vitest 887 pass, typecheck clean. npm run check (build/smoke) not run.

## Fix
Removed duplicate DUE_SCAN_MS from controller.ts; imported from core/library/source-sync (test too). takeFromSource is not in the library barrel, import left direct. Typecheck and src/main tests pass.
