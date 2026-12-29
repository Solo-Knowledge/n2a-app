# Task 2 report
Done: migration 13->14 (text_rules, text_issues, stories.rules_off, chapters.rules_hash/scan_key), text-rules.ts (effectiveRules, isScanned, scanChapter, scanStale), contentHash/speechReader/chapterReading/saveReading/updateChapter/deleteStory hooks in library.ts, runChapter scan loop (max 3) in worker.ts, makeV13Library, open.test 13->14, index.ts exports, 13 tests in text-rules.test.ts.
Notes:
- NFC: rules_hash is NULL when applyRules(cleaned) equals NFC(cleaned), so a non-NFC chapter with no matching rule keeps contentHash (tested). Reading for such a chapter without rules is still the old path (speechReader returns undefined).
- text-rules.ts imports normalizeStoredText (value) from library.ts: a runtime import cycle, only function-level use, works in tests; brief said type-only import.
- scope_key for 'truyen' rules = String(story.id); 'provider' = provider id; 'nguon' = source id or "file".
- Nothing calls scanStale yet (controller scheduling is later tasks).
- Full npm test (1191 pass) and typecheck pass.
