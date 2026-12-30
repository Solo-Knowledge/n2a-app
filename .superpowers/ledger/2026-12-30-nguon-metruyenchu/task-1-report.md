# Task 1 report: module metruyenchu.com.vn

Status: DONE. Commit `2e3fae8` feat(sources): module nguồn metruyenchu.com.vn

## Files
- `src/core/sources/metruyenchu-com-vn.ts`: `makeMetruyenchuComVn(base?)`, id `metruyenchu-com-vn`, name `metruyenchu.com.vn`, default `https://metruyenchu.com.vn/`.
- `src/core/sources/metruyenchu-com-vn.test.ts`: 26 tests (all cases of the brief, plus id/name/home).

## TDD
- Test written first; `npx vitest run src/core/sources/metruyenchu-com-vn.test.ts` failed (module not found).
- After the module: 26/26 pass. `npm run typecheck` clean. `npx vitest run src/core/sources src/boundaries`: 11 files, 121 tests pass.

## Behaviour
- suggestions: "Truyện hot" = `#slide .item`; "Truyện đã hoàn thành" = `.item` of the `.full-wrapper` whose `h2` text (lowercased) is "truyện đã hoàn thành" (the site writes "Truyện Đã Hoàn Thành"). Link = first `a[href]`, name = `h3`, cover = `img`. Empty row throws.
- search: `/search?q=<encodeURIComponent>`; `.truyen-list .item`, `h3 a`, author link containing `/tac-gia/` ("Đang cập nhật" -> undefined), count from `p.line` "Số chương :". No hits: [] only if `.title-list` contains "Không có kết quả nào" and there are no unparseable items; otherwise SourceLayoutChanged.
- story: `h1[itemprop=name]`, "Số chương" from any `li` (required), `og:image` else `img[itemprop=image]`, `[itemprop=author]`, `.li--genres a`, `[itemprop=description]`; `chaptersApprox: true`.
- toc: `#chapter-list li a` on page 1; later pages `<base>get/listchap/<bid>?page=<k>` as JSON `{ data }` (bad JSON / non-string data -> SourceLayoutChanged). Pages = max k of `page(<bid>,<k>)` in `.paging`; a `page(...)` with another bid throws; pages > 1 without `input[name=bid]` throws. No paging and >= 100 entries: needs "Số chương" <= entry count. Each later page: `a.active` must equal k, middle pages must equal page 1's length, last page 1..page-1 length, no url repeated (checked across the whole toc, page 1 included). All checks run before `onPage` for that page. `index` = position (1-based). Prefix "Chương N:" stripped; "Chương N" alone kept. Abort checked before each page request.
- chapter: order = missing `.truyen`/`.current-chapter` -> throw; remove script/style; `#formcode` -> locked; text -> ok; any element other than p/br/div/span -> throw; else `{ kind: "ok", text: "" }` with a comment explaining `acceptChapterText` turns it into a per-chapter error and it is never saved.

## Concerns / notes
- The last toc page bound is "<= page 1's length" rather than a literal 100 (page 1 always has 100 when paged on this site; equivalent in practice).
- A `script`-only `.truyen` gives empty text (scripts removed first) — covered by a test; consistent with the spec's "blank" rule.
- No registration (Task 2). No fixture edits, no network, no ignoreRobots, no access-code code.
