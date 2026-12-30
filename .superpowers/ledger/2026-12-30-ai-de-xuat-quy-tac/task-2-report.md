# Task 2 report
Done: proposals.ts (prompt, parser, PROPOSAL_MARK), fake provider answers by kind, wording changes (index.ts, view.ts, SettingsScreen.tsx, tests, scripts/e2e/app.mjs).
TDD: proposals.test.ts first failed (module not found), then passed.
Tests: vitest src/core/ai, library/ai.test.ts, renderer: 171 passed; typecheck clean.
Notes: PROPOSAL_MARK = "N2A-DE-XUAT-QUY-TAC". Prompt item lines are JSON starting with `{"n":` (fake parses them). giu/cat force value "". Entries doc/sua with empty v are dropped.
