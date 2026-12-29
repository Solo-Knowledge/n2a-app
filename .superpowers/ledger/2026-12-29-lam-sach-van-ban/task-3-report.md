# Task 3 report
- core/library/text-rules.ts: cleanView, addTextRule (validation, Vietnamese messages), removeTextRule, setRulesOff, fixIssueHere (via chapterReading + saveReading, merged reading like the scan). Exported from index.ts. storyInfo has textIssues.
- main/api.ts: cleanView, addTextRule, removeTextRule, setRulesOff, fixIssueHere. controller.ts: cleanView in READS; scheduleTextScan/stopTextScan (serialized, `again` flag, one `changed` per run when result > 0), called on open/change library, on every emit of changed/downloads, and stopped wherever stopAssetPrep is. No new AppEvent.
- Choices: bo-qua pattern stored lowercase NFC (= issue key); replacement forced "" for non-thay kinds; builtinCuts in cleanView = 1/0 (source has built-in cuts); provider name = custom label or "Edge"; fixIssueHere replaces every occurrence of phrase within that line.
- Tests: 8 new in text-rules.test.ts, 4 new in controller.test.ts (scanStale hooked by mocking core/library/text-rules; mocking index broke an existing spy on assets).
- npm test: 1203 passed, 1 skipped; typecheck clean.
