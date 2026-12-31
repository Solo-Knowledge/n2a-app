# Task 8 report
Added src/core/proxy/{parse,store}.ts + tests (16 tests). TDD: first run failed (modules missing); one test bug fixed (the password test must inspect ids/bad only, since ProxyLine holds pass by contract).
Extras: parseProxies also returns `duplicate`; `maskLine` exported (hides passwords in bad-line text).
Full npm test: 1691 pass; history.test.ts "under 1 MB" failed once under full load, passes alone (flaky, not touched). typecheck OK.
Concern: bad-line mask for no-@ lines keeps only host:port:… ; add() writes via temp+rename (0600), serialized by a promise chain.

## Fix (review)
maskLine now masks a no-'@' two-part line whose second part is not a port (user:SECRET -> user:***). Tests added (u:SECRET8, http://u:SECRET8). 16/16 pass, typecheck OK.
