# SDD ledger — plan: docs/superpowers/plans/2026-12-30-ai-de-xuat-quy-tac.md
Spec: docs/superpowers/specs/2026-12-30-ai-de-xuat-quy-tac-design.md (reachable)
## Preflight table
| Pair | Produces/consumes | Finding |
|T1-T3| Candidate, openText -> rule-proposals | consistent |
|T2-T3| ProposalAnswer/parse -> reviewCandidates | consistent |
|T3-T4| rule-proposals fns -> api | consistent |
|T4-T5| IPC -> ProposalsTab | consistent |
|T1..T6 self| each task text self-consistent | ok |
Ruling: Task 6 Step 5 e2e needs Electron+display; run if available, else record under "Cần người kiểm tra" — cost: unverified e2e.
Ruling: Task 6 Step 2 measurement/Step 4 merge origin/main: do locally without push.
## Cần người kiểm tra
(none yet)
## Tasks
- Task 1: complete (commits 4775db6..d297fe5, review clean; minors parked: candidates.ts:285 flagged-key case dedupe, \uE000 in rac key)
- Task 2: complete (commits d297fe5..HEAD, review clean; minors fixed)
- Task 3: complete (commits b5cb12f..c8b95c8, 1 fix round: AI error text hidden; minors parked: roughRule hidden-row dead end, addProposals 'added' excludes already-done, story removed during find -> storyRow error not 'Đã huỷ.')
- Task 4: complete (commits c8b95c8..ebdff8b, review clean; minor parked: prepareProposals during running proposeNext may resend a batch; renderer must guard)
- Task 5: complete (commits ebdff8b..c428c3f, review clean; minors parked: ProposalsTab.tsx:335 Huỷ hidden if provider null mid-run; finally reload after unmount)
## Cần người kiểm tra (so far)
- Cuộn 300 mục ở cửa sổ nhỏ nhất 960x600; Huỷ khi quét / khi gọi; lỗi ở lượt 2/3; chữ "lượt 2/4"; đánh dấu mục failed; xem giao diện trên Windows; thử với model thật.
- Task 6: complete (commit 01e8548; reviewed together with final whole-branch review; perf fix in candidates.ts)
