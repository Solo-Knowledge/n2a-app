# Task 4 report
Deleted src/cli, build-cli.mjs, package-win.mjs, e2e/interrupt.mjs, ctrlc-helper.cs. Edited package.json (bin, build:cli, package:win, postject devDep removed; check without build:cli; test:e2e stub), package-lock.json, scripts/paths.mjs, src/boundaries/scan.ts + scan.test.ts.
Tests: before 745 passed | 3 skipped (53 files); after 676 passed | 3 skipped (51 files). npm run check passes.
Concerns: scripts/package-installer.mjs:39 still copies dist/cli/n2a.js (installer, to be removed later); comment in src/core/providers/index.ts:18 mentions e2e-interrupt; README/AGENTS.md mention CLI (Tasks 7-8). postject remains in lockfile as transitive dep of electron-builder (line 643).
