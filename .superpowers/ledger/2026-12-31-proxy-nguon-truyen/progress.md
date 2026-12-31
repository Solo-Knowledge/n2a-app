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
- Task 10: complete (commits 8273a0b..1f86ee2, review clean; minors: config.ts proxy setter re-reads file and replaces whole proxy object; sequential same-exit-IP all-fault untested)
- Task 11: complete (commits 3cd5a47..5b70a20, 1 fix round: abort test, tunnel-leak via http.ts report{aborted}). Ruling: reviewer's '500 lines' file-size finding rejected (constraint means max 500 proxy lines). Carry T12: controller must call pool.check(newIds) after setLines. Minor: home test not repeated within 30s window.
- Task 12: complete (commits 5b70a20..3852d78, review clean; minors: proxySecrets re-reads proxies.txt per log write; secrets <4 chars unmasked; sources-changed event per proxy check -> T14 debounce)
- Task 13: complete (commits 3852d78..761d2ed, review clean; minors: perSource test vacuous max on empty map; shared-exit-IP dying line untested; perSource suggestion shows '1 lượt/phút')
- Task 14: complete (commits 761d2ed..775cfdd, review clean; minors: "Kiểm tra tất cả" not disabled while checking; fixed mode with no chosen row shows no hint)
- (T14) Cần người kiểm tra: màn hình Proxy trong Cài đặt và "Chọn proxy khác" nhìn tay (chỉ có ảnh chụp tự động của implementer).
- Task 15: complete (commits 775cfdd..4f706bf, review clean; minors: step1 never reaches the block; step3 fragile to step2 length; proxy-server Linux-only)
- Task 16: complete (commits 4f706bf..cc34ae0, review clean; parked minors: --per-minute has no upper cap; proxy id prints username; err.message not redactSecrets-wrapped)
- Final review: 1 Important (lane stall on long limit) fixed in 836c2e3,18e774c,a8fe556; re-review clean of Critical/Important. Parked: (A) non-abort error in runDownloads leaves parked steps alive; (B) wake lost for idle pieces while another step runs; (C) 24h cap on 429 fault not written in spec/BR-11; plus final-review minors 5 (one-proxy fault in 30s trust window).
Ruling: no second fix wave for re-review minors A-C — skill allows only one wave — cost: possible rare duplicate step after unexpected DB error; lost wake until next wake.
