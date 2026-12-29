# Task 5 report
Done: view.ts (SWITCH_LABELS, impactQuestion) + tests; RuleBlock.tsx (extracted; CleanDialog now uses it through a small `Level` wrapper that keeps the "Áp dụng cho N truyện" note); TextRulesSettings.tsx; SettingsScreen section `set-text` after `set-sources`.
Not done: Step 4 visual check (no display/screenshot possible here); typecheck and vitest pass (84 files, 1289 tests).
Notes: confirm is skipped when textImpact returns 0 (no story affected). Cancel leaves checkbox (controlled) and typed text unchanged. Removing a rule also asks via textImpact.
