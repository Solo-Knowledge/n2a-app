# Task 6 report
RED: controller.test.ts `discover` block: 8 failed with "Lệnh không hợp lệ: discover*"; transfer.test.ts: 2 new tests failed (no `sources`). config.test.ts was written after config.ts (passed at once; honest note, not observed red).
GREEN: `npm run typecheck` clean; `npx vitest run` 57 files / 766 tests pass.
Done: core/sources/config.ts; transfer.ts (`sources` export/parse/plan/apply in the single updateUserConfig, absent = valid, `ProviderPlan.sources`); Library.fetchSummary; Controller (wakeDownloads/stopDownloads, io abort+await, progress, events, READS); api discover*/setSourceEnabled/retry*/downloadsStatus; ipc.ts (`downloads` event, DownloadStatus).
Notes: Controller imports VERSION itself (index.ts unchanged, env defaults to process.env). Discover refuses disabled sources (InputError). discoverCover allows only covers a source returned (any https host) or urls a source owns; png/jpeg/webp/gif, <=2 MB, LRU 200. settings-transfer.ts needs no change (plan spread carries `sources`). UI for sources import preview is not rendered (later task).

## Fix round (review)
1. `PoliteClient.getBytes(url, { maxBytes, accept })`: content-type checked and Content-Length compared before the body is read; streamed body counted and cancelled when over the cap; refusal = InputError. Tests in http.test.ts (RED observed with the old http.ts: 3 failed; GREEN now). `discoverCover` passes 2 MB + png/jpeg/webp/gif, refuses non-https unless the url is one the source itself owns (the e2e local server is http), tests incl. LRU 200.
2. Controller: `closing` flag + order stopWorker, stopSweep, stopDownloads, close (tryOpen, chooseLibrary, shutdown); `wakeDownloads` is a no-op while closing. Test "a wake during the close..." RED without the flag (1 failed), GREEN with it.
3. api uses `sourceEnabled`; vacuous assertions replaced (resumeFetch clears fetchError; switching test).
Command: `npm run typecheck && npx vitest run` -> 57 files, 772 tests pass.
