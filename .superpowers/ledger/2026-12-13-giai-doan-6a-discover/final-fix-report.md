# Final fix wave, phase 6a
Done: I1 (toc Transient/NotFound persists fetch_error, per story; resumeFetch restarts), I2 (network/timeout backoff 5/15/45/120 s in exchange(), no retry on abort; TRANSIENT_STREAK=5 stops story + persisted message "Mất kết nối tới <nguồn>, bấm Tải tiếp để làm tiếp." and stops the source for the run), I3 (StoryDetail loads once in useEffect, savedSlug set from save result), M1, M2 (pre-check fetch_state IS NOT NULL before writing file, so user text is never touched), M3, M4, M8.
Ruling: Retry-After cap of 120 s stays.
Commands: npm run typecheck OK; npx vitest run 57 files / 787 tests pass; build:app + build:e2e-tools + test:e2e:flows all OK (d6-discover OK).
Note: red phase not separately observed for the new tests.
