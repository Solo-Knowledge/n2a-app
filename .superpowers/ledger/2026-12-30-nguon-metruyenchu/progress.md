# SDD ledger — plan: docs/superpowers/plans/2026-12-30-nguon-metruyenchu.md
Preflight: T1 (new module+test) -> T2 (consumes makeMetruyenchuComVn, registers, e2e, docs) -> T3 (verify). Shared interface only the factory; no conflicts found.
- Task 1: complete (commits 3dd1609..2e3fae8, review clean). Minor parked: no cap on page count; last-page bound = page-1 length.
- Task 2: complete (commits 2e3fae8..f167f04, review clean). Minor: verify roadmap estimate (~1600 pages, 35-40 min) against spec.
- Task 3: complete (npm run check, e2e flows, e2e app pass; no diff in library/main/renderer/.github). Cần người kiểm tra: test:network -- metruyenchu chưa chạy; thử thật 1 truyện ngắn + audio; truyện >200 chương.
