# SDD ledger — plan: docs/superpowers/plans/2026-12-28-nguon-truyenhh.md
Spec: docs/superpowers/specs/2026-12-28-nguon-truyenhh-design.md
## Preflight
| Pair/Task | Finding |
|---|---|
| T1 own | consistent |
| T1->T3 ignoreRobots | consistent |
| T2->T3 fixtures | consistent; T2 needs network (may be blocked -> blocker per plan) |
| T3 own | consistent |
| T3->T4 makeTruyenhhCom | consistent |
| T4 own | network test may fail on CI IP -> note in PR |
Ruling: branch already checked out (nguon-truyenhh), plan says create from main — runner overrides.
## Cần người kiểm tra
Task 1: complete (commits 8fbf6f5..95587cb, review clean; Minor: extra matcher edge-case asserts not added)
Task 2: complete (commits 95587cb..2303ad9, review clean)
Ruling: Task 3 toc last index is 1989 (data-o; site skips #1951; 1988 entries) not plan's 1988 — spec selector table says data-o, fixture is ground truth — cost: if wrong, one-line change to use row position; index only used as fallback title.
Task 3: complete (commits 2303ad9..79e0945, review clean). Parked Minor: truyenhh-com.ts:61 pager not cross-checked against data-total*; sr-list with unparsable items returns []; data-total="" reads 0.
Task 4: complete (commits 79e0945..18a50b5, review clean). Minor: e2e assertion label loose.
Final review: fixed via a6e2ded (pager/data-total/search/data-total empty), re-review Approved. Parked Minor: webnovel paragraphs() now breaks on </p></div> (shared html.ts); partial toc pages may be handed to onPage before a later page throws (toc_done not set); e2e label loose.
