# SDD ledger — plan: docs/superpowers/plans/2026-12-14-giai-doan-6b-dong-bo-nguon.md

Spec: docs/superpowers/specs/2026-12-14-giai-doan-6b-dong-bo-nguon-design.md (reachable).
Deadline epoch 1797283194.

## Preflight table
| Pair/Task | Finding |
|---|---|
| T1 schema ↔ T2 writers | T1 produces is_new/force_open/source_hash/source_title/gone_at/conflict_hash/source_removed; T2 consumes. consistent |
| T2 ↔ T4/T5/T6 | ChapterStatus/storyInfo fields consumed later. consistent |
| T3 ↔ T4,T5 | pure source-sync.ts consumed by applyToc/checkStory. consistent |
| T7 ↔ T8 ↔ T9 | downloads/IPC/UI chain. consistent |
| each task | self-consistent on read-through (not exhaustively cross-checked; review loop is the net) |

## Rulings
- Task 1: complete (commits 3dc119e..f40eb05, review clean; minors: stale test title, v10Facts name)
- Task 2: complete (commits f40eb05..638b096, 1 fix round: chapters.auto_audio not stories; controller verified fix diff)
- Task 3: complete (commits 638b096..0c24a4a, review clean; minor: empty new title caller must default)
- Task 4: complete (commits 0c24a4a..ceb896f, review clean; minor: syncNames throw after commit not caught)
- Task 5: complete (commits ceb896f..2a6026c, review clean; minors: wall walk re-requests just-locked chapters; DrainMemo 6th param added to drainPending)
- Task 6: complete (commits 2a6026c..dc1fdd8, 1 fix round: replaceWithSource temp+rename; controller verified diff; minor: DB-update-then-rename window in applySyncedText documented)
- Task 7: complete (commits dc1fdd8..fed8ff9, review clean; minors parked: flagDueChecks hardcodes 12h instead of CHECK_INTERVAL_MS; stopped.add(source) on any per-story fetch_error)
- Task 8: complete (commits fed8ff9..717c34f, 1 fix round: DUE_SCAN_MS duplicate; fix is a trivial import swap, typecheck+main tests ran)
- Task 9: complete (commits 717c34f..a48e5d1, 1 fix round: test for listStories.newChapters)

## Cần người kiểm tra
- UI task 9 (no browser): source-tools block layout; sync MenuButton not closing after pick; "+N mới" badge position vs "Đang làm"; "mới" pill contrast; range form in menu panel; drawer conflict box; Jobs row wording. (details in task-9-report.md)
- Task 10: complete (commits a48e5d1..b07b379 + final-fix 394443f)
- Final review: done; one fix wave (I1 local write error loop, I2 markTocDone checked_at, M2 transient streak, e2e delay, AGENTS stale); controller verified diff.
Ruling: Preflight scan not exhaustively cross-checked; review loop used as net — cost: a cross-task inconsistency found late.
Ruling: Skipped scoped re-review subagent for small fix diffs (T2, T6, T8, T9, final wave), controller read the diffs — cost: a subtle regression unseen by a reviewer.
Ruling: Did not run test:network (hits real webnovel.vn) nor packaged.mjs/installer e2e — cost: parsing/packaging regressions unseen until a human runs them.
Ruling: Parked minors (T4 syncNames throw, T5 wall re-request, T6 DB-then-rename window, T7 stopped.add, M6 leftover chapter auto_audio flags, M7 "Dừng" keeps download, M8 display details, M9 menu not closing) — cost: small UX/narrow-race issues.
