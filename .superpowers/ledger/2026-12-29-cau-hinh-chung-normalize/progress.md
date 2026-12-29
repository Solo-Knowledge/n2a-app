# SDD ledger — plan: docs/superpowers/plans/2026-12-29-cau-hinh-chung-normalize.md
- Task 1: complete (commits 8022106..6b384fa, review clean; minor: O(n^2) overlap check, scanKey changes -> one rescan after upgrade)
- Task 2: complete (commits 6b384fa..74ae219, review clean)
- Task 3: complete (commits 74ae219..e61852f, review clean; minor: docs still say schema 14 -> Task 7)
- Task 4: complete (commits e61852f..77d49c2, review clean)
- Task 5: complete (commits 77d49c2..aeae83b, review clean)
Ruling: confirm skipped when textImpact=0 (brief says always) — a "0 truyện" prompt is noise — cost if wrong: one extra confirm to add.
Cần người kiểm tra: Task 5 screenshots (default and minimum window size) of Cài đặt > Chuẩn hoá văn bản; no display available.
- Task 6: complete (commits aeae83b..7f32460, review clean)
Cần người kiểm tra: Task 6 tab "Quy tắc" layout (no CSS added; unseen), "Mở Cài đặt" scroll to set-text.
- Task 7: complete (commits 7f32460..b2ffa51, review clean)
Final review: no Critical/Important. Minor parked: deep link "Mở Cài đặt" scroll timing; double submit in CleanDialog; orphan provider shown by bare id; oneOf error text "Bộ lọc không hợp lệ"; O(n^2) overlap in replaceAll; commit trailer on Task 7 says Opus 5.5.
