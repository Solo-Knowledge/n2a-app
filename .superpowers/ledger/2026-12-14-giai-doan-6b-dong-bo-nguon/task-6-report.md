# Task 6 report
Implemented Library.syncTargets/previewSync/requestSync/nextSyncChapter/applySyncedText/clearSyncWanted/resolveConflict/replaceWithSource (library.ts) and syncStory/takeFromSource (source-check.ts). 8 new tests in source-check.test.ts (all pass); full vitest 871 pass; typecheck clean.
Notes: applySyncedText for "update" does conditional DB UPDATE first, then rename (revert row if rename fails); a user edit landing in the instant between them is not covered. kept-edit counts into `same`; a "skipped" chapter (edited meanwhile) clears its flag and is not counted in the summary. previewSync seconds = chapters (1 s/request).

## Fix (review)
`replaceWithSource` now writes a `.new-*` temp file (no mkdir) and renames, then updates the row; a missing chapter/story returns quietly. Skipped chapters count under `same`. Test: takeFromSource leaves no `.new-*` files and text is correct. Library tests 327 pass, typecheck clean.
