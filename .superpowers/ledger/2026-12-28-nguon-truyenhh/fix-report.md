# Fix report: truyenhh.com review findings

Commit: see `git log -1` (fix(sources): truyenhh.com không lưu mục lục bị cụt)

## Changes (src/core/sources/truyenhh-com.ts)
1. toc
   - `dataTotal(doc)`: `data-total` must be all digits after trim; missing/blank/other -> null (never 0).
   - `pageCount`: total is required in every case; with a pager, total must be >= 1 and `maxDataPage * rowsOnPage1 >= total`, else SourceLayoutChanged before onPage.
   - Pages 2..N: `currentPage(doc)` (`.chuong-pager .cp-btn.current`, fallback `.cp-info b` = "Trang <b>k</b>", both seen in story-long.html / toc-last.html) must equal k, and the page must bring at least one url not seen on earlier pages; otherwise SourceLayoutChanged before that page's onPage.
2. search: `.sr-list` present with zero parsed hits throws if any `.sr-item` exists, or if there is no `.empty-search-state` anywhere. search-empty.html (no .sr-list) still -> [].
3. story(): uses `dataTotal`; blank/missing throws SourceLayoutChanged.

## Tests (truyenhh-com.test.ts), written RED first (14 failed before the fix)
- Long-toc rig now generates pages 2..39 from story-long.html with rows shifted by 50*(k-1) and the pager marking k; old assertions kept.
- data-total null/""/" "/abc/0/-3/12.5 on a paged toc; pager too short (2001 > 40*50); site ignoring ?tc=; page marked k but repeating urls; page without marker; story() and short toc with blank data-total; .sr-list empty/broken items.

## Verification
- `npx vitest run src/core/sources src/main src/core/library`: 34 files, 604 tests passed.
- `npm run typecheck`: clean.

## Concerns
- The current-page marker check means a real site redesign of the pager fails the toc loudly (intended).
- `scripts/e2e/flows/discover-truyenhh.mjs` only serves the short story, so it is unaffected; e2e not run here.
