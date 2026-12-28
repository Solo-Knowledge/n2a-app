# Task 3 report: module nguồn truyenhh-com

Commit: 79e0945 `feat(sources): module nguồn truyenhh.com`

## Files
- `src/core/sources/html.ts` (new): `clean`, `paragraphs` (breaks on `<br>`, `</p>`, `</div>`).
- `src/core/sources/webnovel-vn.ts`: imports `clean`/`paragraphs` from `html.ts` (local copies removed).
- `src/core/sources/truyenhh-com.ts` (new): `makeTruyenhhCom(base = "https://truyenhh.com/")`, id `truyenhh-com`, name `truyenhh.com`.
- `src/core/sources/truyenhh-com.test.ts` (new): 21 tests, `rig` as in webnovel-vn.test.ts, `/robots.txt` = fixture robots.txt.

## Step 1 (refactor)
`npx vitest run src/core/sources/webnovel-vn.test.ts` -> 10 passed, test file unmodified.

## RED
`npx vitest run src/core/sources/truyenhh-com.test.ts` -> FAIL: `Cannot find module './truyenhh-com'` (Test Files 1 failed, no tests).

## GREEN
- `npx vitest run src/core/sources/truyenhh-com.test.ts` -> Tests 21 passed.
- `npx vitest run src/core/sources` -> Test Files 5 passed, Tests 56 passed.
- `npm run typecheck` -> clean. `npx vitest run src/boundaries` -> 18 passed.

Mutation checks (reverted): disabling the `data-total > rows` guard fails the "pager cannot be read" test; reducing the ad
selector to `style` fails the ad test and the empty-content test.

## Review focus
1. toc: no `.chuong-pager` and `data-total` > rows on page 1 (or `data-total` missing) -> SourceLayoutChanged, computed before
   the first `onPage`; test asserts onPage never called (fixture story-long with the `<nav class="chuong-pager">` removed).
   A pager with no readable `data-page` also throws.
2. search: `encodeURIComponent(query.trim())`; test asserts `requested == ["/?s=a%20%26%20b%23c%2Bd"]`.
3. Block page `Just a moment...` (HTTP 200): search (no `.sr-list` and no `.empty-search-state`), suggestions, story, toc and
   chapter all throw SourceLayoutChanged (tested for each). story.html given to search also throws.
4. chapter: `script, style, .th-qc, .th-aff-slot` removed from `.chuong-content` before reading; empty text throws; never
   returns `locked` (comment in code: locked HTML unknown, such a page fails instead of being saved).
- `ignoreRobots` appears only in `search` (the one `page(..., true)` call); a test shows a disallowed path
  (`/kho-luu-tru/...`) via `chapter` is refused with SourceRefused and no request.

## Concern: last toc index 1988 vs fixture
The brief says "last entry index 1988". The spec's binding selector table says the number comes from `data-o`. In the
fixture `toc-last.html` (page 40) the rows run `data-o` 1952..1989 (38 rows); pages 1-39 hold 1950 rows, so the source
skips number 1951 and the last `data-o` is 1989 while `data-total` is 1988. I kept `data-o` (spec) and the test asserts
the last entry is `{ url: .../chuong-1989/, title: "Chương 1989", index: 1989 }` plus a total of 1988 entries
(39*50+38 = data-total). If the plan really wants positional indexes, change `tocEntries` to `(page-1)*50 + i + 1`; note
`index` is only used by the library as a fallback title (`Chương ${index}`), so data-o matches the site's own label.

## Other notes
- toc titles drop `Chương N:`; a row that is only "Chương N" keeps it. `chapter` returns no title when `.rh-chuong` is only
  "Chương N".
- Story author: first `/tac-gia/` link inside `.truyen-detail-info` (story-long has a second one in "Cùng tác giả").
- Not done here (later task): registering the source in `index.ts`, e2e base env var, docs.
