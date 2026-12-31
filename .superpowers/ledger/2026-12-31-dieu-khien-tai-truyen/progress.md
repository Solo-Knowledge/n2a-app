# SDD ledger — plan: docs/superpowers/plans/2026-12-31-dieu-khien-tai-truyen.md
Spec: docs/superpowers/specs/2026-12-31-dieu-khien-tai-truyen-design.md
Preflight: tasks 1-9 are sequential, each builds on prior (http.ts -> types/openToc -> schema -> scheduler -> ...). No conflicts found on skim. Deadline for new tasks: 1798733689.
## Cần người kiểm tra
(none yet)
Task 1: complete (commits 9039168..6fe6581, review round1 fixed)
Ruling: Task 1 fix round not re-reviewed separately (small, tests added) — time budget for 9 tasks — final whole-branch review is the net.
Task 2: complete (commits 6fe6581..57374c3, review clean; minors parked)
Task 3: complete (commits 57374c3..b1607b6, review clean)
Note for Task 4: `selected` work must drain ONLY force_open=1 chapters, first, and must not download other chua-tai chapters of a paused story (reviewer Important finding, parked to Task 4). Task 7: clean unused DUE_SCAN_MS import in controller.test.ts; scanDueChecks stub to implement.
Task 4: complete (commits b1607b6..014ca99, review clean, 6 minors parked)
Parked minors T4: stale progress for dropped stories of a stopped source (T7/8); sync layout-change keeps sync_wanted; storeFetchedText false ends whole piece; orphaned JSDoc library.ts; redundant cache.pages line; TocCache lingering.
Task 5: complete (commits 014ca99..c542278, review clean; 5 minors parked: syncNames warnings dropped in applyTail, no tocTrustProblem in tail, etc.)
Task 6: complete (commits c542278..c42871a, review clean)
Task 7: complete (commits c42871a..1094329, review clean; minors parked)
Task 8: complete (commits 1094329..1e6f89b, review fix round1 applied w/o re-review)
Task 9: complete (commits 1e6f89b..f07fe17; e2e ran under xvfb, passed)
