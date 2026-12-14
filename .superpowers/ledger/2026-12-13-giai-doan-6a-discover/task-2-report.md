# Task 2 report
Done: core/sources (types, errors, robots, http PoliteClient), errorCode extended, scan rule for node-html-parser (9.0.22 pinned), tests.
Tests: typecheck clean; vitest 715 passed (53 files).
Notes: client follows redirects manually (same host only, login path refused); robots fetch goes through the same host lane; robots fetch failures (non-404 error) are not cached and allow the request; timeout uses real setTimeout (timeoutMs option), not injected sleep; lane stays held during backoff sleeps.

## Fix round
- robots.txt: network error/timeout -> SourceTransient; 429/5xx use the same backoff then SourceTransient; 401/403 -> SourceRefused; 404/other 4xx allow; failures never cached as allow-all.
- Retry-After capped at 120 s. SourceLayoutChanged already yields the exact mandated sentence when detail is empty (unchanged).
- Removed dead code in http.test.ts; added test "robots.txt failures do not fail open".
- Command: `npm run typecheck && npx vitest run src/core/sources src/boundaries` -> typecheck clean, 6 files / 32 tests passed.
