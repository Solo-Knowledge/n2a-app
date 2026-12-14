# Task 4 report
RED: `npx vitest run src/core/library/sourced.test.ts` failed: Cannot find module './downloads'.
GREEN: sourced.test.ts 12 passed; `npm run typecheck && npx vitest run`: 55 files, 738 tests passed.
Implemented in library.ts (addStory source, findSourced, appendTocEntries, markTocDone, storeFetchedText, setFetchState, markRestLocked, setStoryFetchError, downloadWork, nextPendingChapter, retryFetch, retryFetchFailed, resumeFetch, assertTocDone on add/move/delete, setStory sourceUrl lock), downloads.ts (saveFromSource), index.ts export.
Notes: storeFetchedText writes the temp file without mkdir (story folder gone => false), renames, then UPDATE; if 0 rows changed it removes the file and returns false. setStory only refuses a sourceUrl that differs from the stored one. Cover failure (download, convert or unreadable image) falls back to the drawn thumbnail with a warning. Extra tests: no job from appendTocEntries with autoJob, no-cover story has no warning.
