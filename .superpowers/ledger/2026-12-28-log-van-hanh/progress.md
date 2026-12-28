# SDD ledger — plan: docs/superpowers/plans/2026-12-28-log-van-hanh.md

Spec: docs/superpowers/specs/2026-12-28-log-van-hanh-design.md (exists).
## Preflight
| Pair/Task | Finding |
|---|---|
| T1 | consistent |
| T2 | consistent; uses OpLog write from T1 |
| T3 | consistent; log.mjs extended (T1 creates it), uses h.relaunch from T1 |
| T1-T3 share log.mjs | T3 says its part runs before T1's part; fine |
Ruling: none needed.
## Cần người kiểm tra
- Windows thật: mở thư mục log từ menu/Cài đặt, kill app bằng Task Manager rồi mở lại thấy previous-run-unclean.
Task 1: complete (commits 5432b6e..1b0052e, review clean; Minor parked: stale comment oplog.ts:125 about story names, \n repair only in unclean branch — fold into Task 3 docs pass)
Task 2: complete (commits 1b0052e..2203992, review clean; stale comment from T1 fixed)
Task 3: complete (commits 2203992..affdf3f, review clean; Minor parked: report.ts String(e) in error listener can throw for exotic objects; use textOf)
