# SDD ledger — plan: docs/superpowers/plans/2026-12-13-giai-doan-6a-discover.md
Spec: docs/superpowers/specs/2026-12-13-giai-doan-6a-discover-design.md (reachable)
## Preflight
Tasks chained linearly (1→2→3→4→5→6→7→8→9); each consumes interfaces from earlier ones; no contradictions found on read. Task 7 view.ts / Task 8 view.ts share file, additive.
Ruling: network test (Task 3 step 5, capture script) needs real webnovel.vn; if network is unavailable, hand-write fake fixtures per plan rules and record under Cần người kiểm tra — costs: fixtures may not match real site.
Ruling: Task 8 step 4 perf measure in dev app and Task 9 packaged/e2e need display/Windows; run what is possible under xvfb, else list under Cần người kiểm tra.
## Cần người kiểm tra
## Progress
Task 1: complete (commits fde9bb3..4ac2a4f, review clean; minors: worker textless guard emits failed w/o chapter-started — check counts toward WORKER_FAIL_LIMIT; LibraryScreen/JobsScreen job messages lack noText note)
Task 2: minor (deferred): other 4xx on page -> SourceRefused; robots wildcard * $ unsupported; page tests' timeout uses real setTimeout
Task 2: fix round 1/5 (1 addressed, 0 open; commits 0380111..6ea4b90)
Task 2: complete (commits 4ac2a4f..6ea4b90, review clean after 1 fix round; minor deferred: 3xx on robots.txt falls to allow-all)
Task 3: complete (commits 6ea4b90..c4a9322, review clean; minors: empty #chapter-c returns ok '' (Task 5 acceptChapterText covers); webnovel-vn.test lacks throw-path tests)
Task 4: complete (commits c4a9322..1a66fa8, review clean). Minors carried into Task 5 dispatch: addChapter same-sourceUrl branch (library.ts ~905) must also clear fetch_state/fetch_error; setFetchState should guard 'AND fetch_state IS NOT NULL'
Task 5: complete (commits 1a66fa8..40934b1, review clean; minors: zero-width chars in char count; UnlockChapterClick/login-form markers only via source .unlock__chapter; transient toc error not persisted — UI shows via events only)
Task 6: Ruling: discoverCover accepts a non-https URL only when a source owns it (e2e fixture server is http; real source is https-only) — costs: none for user builds, since N2A_E2E is never set
Task 6: fix round 1/5 (2 addressed, 0 open; commits d4453a7..6cad4af)
Task 6: complete (commits 40934b1..6cad4af, review clean after 1 fix round; minors: closing flag in tryOpen lacks try/finally and is a boolean not a counter; import preview UI doesn't show sources changes)
Task 7: complete (commits 6cad4af..08a119c, review clean; minors: loadSuggestions has no seq guard; sidebar queue label stays "Job")
## Cần người kiểm tra (running)
- UI Discover/StoryDetail/Cài đặt "Nguồn truyện": bố cục chưa được xem bằng mắt (Task 7)
Task 8: fix round 1/5 (1 addressed, 0 open; commits 65bf06f..18c2271)
Task 8: complete (commits 08a119c..18c2271, review clean after 1 fix round; minors: windowed list (>300 chapters) can't drag-reorder onto undrawn rows, focus lost when row scrolls out; keyboard move doesn't scroll row into view)
- Cuộn mượt/thời gian vẽ danh sách 3.635 chương chưa đo được (không có màn hình) — cần người kiểm tra (Task 8)
Task 9: Ruling: N2A_SOURCE_MIN_GAP_MS honoured only under N2A_E2E=1 (e2e fixture server; 182 toc pages at 1 s would take minutes) — costs: none for user builds
Task 9: fix round 1/5 (docs contradiction + minors addressed; commits 162c7b9..79ee0c)
Task 9: complete (commits 18c2271..79ee0c, re-review folded into the final whole-branch review)
