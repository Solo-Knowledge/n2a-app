# Task 4 report
Implemented suggest() and openSuggestion() in src/core/sources/suggest.ts; tests in suggest.test.ts (12 table rows + 3 openSuggestion tests).
TDD: red run (stubbed suggest.ts reverted to HEAD): 15 failed; green after implementation: 15 pass. Full npm test: 1611 pass; typecheck clean.
Concern: test and impl were written in the same step; red was demonstrated afterwards by reverting the impl.
Decision: row 28/28 limit(2,60) -> lowest means a perSecond result >=1 that is not lower than the cap returns lowest and does not fall through.
