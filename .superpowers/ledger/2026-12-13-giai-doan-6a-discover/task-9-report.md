# Task 9 report
Build: N2A_OUT_DIR=$PWD/.tmp-out (excluded via .git/info/exclude) npm run build:app && npm run build:e2e-tools
- `npm run check` (N2A_OUT_DIR=.tmp-out): typecheck ok, vitest 57 files / 781 tests passed, build ok, smoke OK (includes new 9 -> 10 check).
- `xvfb-run -a npm run test:e2e:app`: app e2e OK, worker-fail e2e OK.
- `xvfb-run -a npm run test:e2e:flows`: d1-file-tam, d2-import-export, d3-story-dialog, d4-khoang-chuong, d6-discover all OK (discover ~8 s).
- `xvfb-run -a npm run test:e2e:packaged` (built to dist/, ran on Linux): all ok incl. new "Discover trong ban dong goi doc duoc de xuat" (node-html-parser in package). Output in dist/ is gitignored.
Ruling: added N2A_SOURCE_MIN_GAP_MS, read in Controller.http() only when N2A_E2E=1 (e2e uses 20 ms; 182 toc pages would take minutes at 1 s).
Fixture server rewrites https://webnovel.vn/ and https://cdn.webnovel.vn/ to the local server (cdn -> /cdn/ webp).
Close-mid-download: 300 ms delay on first run, app closed at 3/20 chapters; after reopening, chapters already done were not requested again.
Docs: thiet-ke (sec 9), nghiep-vu (BR-08..12), README, AGENTS.md, ROADMAP (6a ticked 2026-12-14, current phase 6b).

## Fix round (review)
Changes: thiet-ke-he-thong schema bullet now schema 10 with new columns; AGENTS.md intro says Discover done + Library bullet mentions schema 10/fetch_*/core/sources; controller.ts parses N2A_SOURCE_MIN_GAP_MS once (empty/NaN -> default); packaged.mjs single node:url import; discover.mjs swallowing .catch removed.
- `npm run typecheck`: ok. `npx vitest run src/main src/boundaries`: 11 files / 135 tests passed.
- rebuilt app, `xvfb-run -a node scripts/e2e/flows/discover.mjs`: d6-discover OK (~8 s).
