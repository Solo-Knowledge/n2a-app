# Task 2 report
Done per brief. RED: 8 new tests failed (6 in sourced.test.ts, 2 in story-page.test.ts) before the change. GREEN: src/core/library 286 pass; full suite 830 pass (60 files); typecheck clean.
Files: src/core/library/library.ts, story-page.ts, sourced.test.ts, story-page.test.ts.
Notes: storeFetchedText now does the UPDATE and the auto_audio -> addToAutoJob in one tx. auto_audio is a per-story flag reset to 0 after the first stored chapter (as the brief says).

## Fix: per-chapter auto_audio
storeFetchedText now uses chapters.auto_audio (reset to 0 in the tx, addToAutoJob only if it was 1, ignores settings.auto_job); stories.auto_audio untouched. Test sets the chapter flag, checks one item, flag 0, story flag unchanged, no second item on re-store. library tests and typecheck pass.
