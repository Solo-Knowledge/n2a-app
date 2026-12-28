# Task 4 report: đăng ký nguồn truyenhh.com, e2e, network test, tài liệu

Status: DONE. Commit `18a50b5` `feat(discover): thêm nguồn truyenhh.com` on `nguon-truyenhh` (not pushed).

## Step 1: RED
`src/core/sources/index.test.ts` (the brief's six assertions, plus one: under `N2A_E2E=1` the truyenhh source owns `${T}a/`).
`npx vitest run src/core/sources/index.test.ts` -> `Test Files 1 failed (1)`, `Tests 3 failed (3)`
(e.g. `expected [ 'webnovel-vn' ] to deeply equal [ 'webnovel-vn', 'truyenhh-com' ]`).

## Step 2: GREEN
`src/core/sources/index.ts`: table `SOURCES` of `{ baseVar, make }` (webnovel-vn, truyenhh-com). Without `N2A_E2E=1` every
source at its real address; with it, only sources whose base variable is set (trimmed, non-empty).
`npx vitest run src/core/sources src/main src/core/library` -> `Test Files 34 passed (34)`, `Tests 588 passed (588)`.

## Step 3: network test
`src/core/sources/truyenhh-com.network.test.ts`: suggestions non-empty row; search "tiền nhiệm đều là alpha" contains
`https://truyenhh.com/truyen/tien-nhiem-deu-la-alpha/`; story has `chapters === 10` and toc yields 10 entries; chapter 1 `ok`, >= 1000 chars.
`npm run test:network -- truyenhh` -> `Test Files 1 passed (1)`, `Tests 4 passed (4)` (7.0 s, real site, not blocked).

## Step 4: flow
`scripts/e2e/flows/discover-truyenhh.mjs`: in-file server on 127.0.0.1 (`/robots.txt`, `/`, `/?s=` -> search.html for
"ngôn triều mộ"/"tiền nhiệm" else search-empty.html, `/truyen/tien-nhiem-deu-la-alpha/` -> story.html, `chuong-1..10/` ->
chapter-open.html, `/wp-content/*` -> tiny webp), `https://truyenhh.com/` rewritten to its base. Sets `N2A_E2E=1`,
`N2A_SOURCE_BASE_TRUYENHH_COM`, `N2A_SOURCE_MIN_GAP_MS=20`, deletes `N2A_SOURCE_BASE_WEBNOVEL_VN`. Checks both rows, search hit
via `/?s=`, save, then within 60 s 10 chapters with `fetch_state IS NULL`, exactly 10 chapters, each `text/<id>.txt` starts
with "Đoạn giả số 1", no job. Added `"discover-truyenhh"` after `"discover"` in `run-all.mjs`.

## Step 5: build + three flows
`dist/` is git-ignored (`.gitignore:7:dist/`).
```
export N2A_OUT_DIR=dist
npm run build:app & npm run build:e2e-tools & wait      # both exit 0
for f in discover discover-truyenhh source-check; do N2A_PROVIDER=fake xvfb-run -a node scripts/e2e/flows/$f.mjs > /tmp/n2a-$f.log 2>&1 & done; wait
```
Last lines:
- `/tmp/n2a-discover.log`: `d6-discover OK (11232 ms)`
- `/tmp/n2a-discover-truyenhh.log`: `discover-truyenhh OK (7387 ms)`
- `/tmp/n2a-source-check.log`: `d6b-source-check OK (31077 ms)`

## Step 6: docs
- README: "(hiện có webnovel.vn và truyenhh.com)".
- AGENTS.md "Story sources": module, `html.ts`, fixtures, capture script, `N2A_SOURCE_BASE_TRUYENHH_COM`, `ignoreRobots` only for
  truyenhh.com search, the N2A_E2E rule (drop sources without base var), flow and network test.
- ROADMAP: §3 exception sentence verbatim; "Sau này" notes truyenhh.com; journal row 2026-12-28 (after 2026-12-24); "Đã xong"
  cell and spec list mention the new source.
- thiet-ke-he-thong.md §9: rows for `truyenhh-com.ts`, `html.ts`; `http.ts` row (wildcards, `ignoreRobots`) and `index.ts` row
  updated; E2e bullet names the new flow.
- Spec Kiểm thử: the third bullet now states the "bỏ nguồn thiếu địa chỉ gốc khi N2A_E2E=1" rule.

## Step 7: full checks
- `N2A_OUT_DIR=dist npm run check` -> exit 0; `Test Files 70 passed (70)`, `Tests 1023 passed | 1 skipped (1024)`, `smoke OK`.
- `N2A_OUT_DIR=dist xvfb-run -a npm run test:e2e:app` -> exit 0; `app e2e OK`, `worker-fail e2e OK`.
- `N2A_OUT_DIR=dist xvfb-run -a npm run test:e2e:flows` -> exit 0; d1-file-tam, d2-import-export, d3-story-dialog,
  d4-khoang-chuong, d6-discover, discover-truyenhh (2374 ms), d6b-source-check, d7-phan-trang, d8-video all `OK`.

## Notes
- No change in `.github/workflows/`, no new dependency, `src/main`/`src/renderer` untouched.
- `packaged.mjs` sets only the webnovel base, so under the new rule the packaged check sees only webnovel.vn (unchanged behaviour); not run here (needs a packaged build).
- Flows that do not set `N2A_E2E` (cache, import-export, ...) still get both real sources, but never open Discover, so they make no source requests.
