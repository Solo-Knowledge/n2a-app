# Task 1 report
Added `handEdits`/`undoHandEdit`/`HandEdit` to speech.ts and new `src/core/text/explain.ts` (`traceSpeech`, `Reason`, `SpeechTrace`) with tests.
TDD: explain.test.ts failed first (module missing). speech tests were written after the implementation (impl was tiny), so no red run for those.
traceSpeech follows the brief: per-line rule groups, greedy matching to splitParagraphs and normalizeForSpeech paragraphs, fallback to autoSpeech lines with "khac" on any mismatch. Raw-line check for "khac" trims line ends only.
Tests: vitest full 85 files / 1278 pass; typecheck clean.
Files: src/core/text/{explain.ts,explain.test.ts,speech.ts,speech.test.ts}.
