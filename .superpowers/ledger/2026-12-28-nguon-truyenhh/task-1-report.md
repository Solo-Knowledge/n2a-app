# Task 1 report
RED: robots.test.ts wildcard test failed; http.test.ts "ignoreRobots lets that one request through" failed (2 failed | 21 passed).
GREEN: `npx vitest run src/core/sources` -> 4 files, 35 passed; `npm run typecheck` clean.
Notes: robots matching via split on `*` + indexOf (no RegExp); `$` only at rule end. ignoreRobots bypasses allowed() only when hops===0; getBytes unchanged.
The redirect and gap tests passed even before the change (flag ignored = robots enforced), as expected.
