# Task 1 report
- Added src/core/sources/net-guard.ts (outsideAllowed, isLoopbackHost, assertHostAllowed, guardedFetch, OutsideBlocked) + test; vitest.offline.ts patches net.Socket.prototype.connect (loopback/local path only), added to vitest.config.ts setupFiles (not network config).
- controller.http() uses guardedFetch(this.env); harness.mjs and packaged.mjs set N2A_LOOPBACK_ONLY=1; three network tests use describe.skipIf(!outsideAllowed()).
- TDD: net-guard.test.ts failed (module missing), then 6/6 passed.
- Full: npm test 1578 passed, 1 skipped; typecheck clean.
- Concern: guardedFetch only checks the URL host (PoliteClient follows redirects manually, one fetch per hop, so each hop is checked).
