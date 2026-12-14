# Task 4 report

Added Library.applyToc (+TocApplyResult) in src/core/library/library.ts, single db.tx re-reading known/removed; tests in sourced.test.ts (5 new). Empty normalized title defaults to "Chương <index>". syncNames only when reordered or a retitle with title != null.
Full vitest 851 pass, typecheck clean.
