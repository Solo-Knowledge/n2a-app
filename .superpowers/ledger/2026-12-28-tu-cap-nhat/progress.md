# SDD ledger — plan: docs/superpowers/plans/2026-12-28-tu-cap-nhat.md

Spec: docs/superpowers/specs/2026-12-28-tu-cap-nhat-design.md (reachable)

## Pre-flight scan
| Pair/Task | Finding |
|---|---|
| T1->T2 (ipc.ts/updater.ts: Updates, UpdateBackend) | consistent |
| T1->T3 (UpdateStatus types) | consistent |
| T2->T3 (api.* commands, READS) | consistent |
| T3->T4 (Update button) | consistent |
| T1..T4 self-consistency | consistent |
Clean.

## Needs human check (Cần người kiểm tra)
- Task 4 real update step runs only on Windows (workflow Installer).

## Tasks
Task 1: complete (commits a4f73a9..1179de5, 1 fix round: runCheck late result race; fix verified by controller diff read + regression test)
Task 2: complete (commits 1179de5..cdb4058, review clean)
Ruling: e2e test:e2e:app times out in this sandbox even on base (env issue) — not a code defect; add to Cần người kiểm tra (run app e2e on a display machine/CI) — cost if wrong: shutdown regression caught in CI e2e-app job.
Task 3: complete (commits cdb4058..af128d5, review clean, 4 minor parked)
Parked minors T3: (a) UpdateBanner auto-install effect could fire if banner remounts while already `ready` (Setup->main swap); (b) update.mjs:65 no-op waitForFunction may flake; (c) import order cosmetic.
Ruling: "Xem thay đổi" and "Mở trang tải" both call openUpdatePage (no separate notes command).
Task 4: complete (commits af128d5..4a69a5d, 1 fix round: app-start log match, CDP page wait)
- 2026-12-28T09:48:16Z: vòng 1 kết thúc (claude: success); thay đổi chưa commit đã bị bỏ
