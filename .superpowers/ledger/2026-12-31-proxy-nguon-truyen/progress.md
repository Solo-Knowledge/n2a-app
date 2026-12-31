# SDD ledger — plan: docs/superpowers/plans/2026-12-31-proxy-nguon-truyen.md
Deadline for new tasks: epoch 1798739205.
Preflight: tasks share files (http.ts T5/T9, controller T1/T6/T12, source-stop T6) sequentially; each consumes earlier outputs per Interfaces. No conflicts found by skim.
Ruling: no worktree/branch/push per run instructions.
- Task 1: complete (commits 2eb5d6d..dbbba90, review clean; minor: test fetch line weak)
- Task 2: complete (commits dbbba90..00a2bfb, review clean; minor: config.ts:164 re-reads file in updateUserConfig callback)
- Task 3: complete (commits 00a2bfb..b679980, review clean; minors: history.calls() lacks upper bound at now (nextCallAt already ignores future calls), loose parse validation, pruning only on write)
- Task 4: complete (commits b679980..daec6b4, review clean)
- Task 5: complete (commits daec6b4..58e23ca, 1 fix round: Retry-After 0 loop fixed). Carry to T6: setSourceLimit commands must call gate.touch(); resume buttons call resumeEarly; e2e not run yet (source-stop.mjs, N2A_SOURCE_MIN_GAP_MS gone -> T7 fastSources).
- Task 6: complete (commits 58e23ca..69e62e8, review clean). Parked minors for T7: api.ts downloadChapters/syncSource wake only when queued>0; tellStop uses blockOf suggestion regardless of kind (limit to limited/refused); sourceLimits unreadable config fails whole list; e2e not run (no Electron).
- Task 7: complete (commits 69e62e8..925b5ea, review clean). E2e (20 flows + app) passed under xvfb in implementer's run. Parked minors: StoryScreen shows two continue buttons while stopped; Settings setTyped reset after Áp dụng; per-notice sourceLimits re-read.
## Cần người kiểm tra
- (T7) Giao diện khung "nguồn bị chặn" và Cài đặt giới hạn: nhìn tay bố cục; Settings khi config.json hỏng; Windows; packaged.mjs mới chỉ kiểm cú pháp.
- Task 8: complete (commits 925b5ea..53bedd5, 1 fix round: maskLine password leak). Note: history.test.ts 1MB test flaky under load once.
- Task 9: complete (commits 53bedd5..8273a0b, 1 fix round: stale home re-check reuse). Ruling: committed src/core/proxy/fixtures/self-signed.key is a test-only localhost cert key — accepted (cost: secret scanners may flag). For T11/T14: checkProxies `offline:true` can follow partial results (message must allow); Tunnel.fetch returns undici Response; 30s whole-call limit must come from caller's signal.
