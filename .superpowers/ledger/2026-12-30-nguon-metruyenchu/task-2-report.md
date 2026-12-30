# Task 2 report: đăng ký, e2e, tài liệu

Status: DONE

## Changes

- `src/core/sources/index.ts`: `metruyenchu-com-vn` registered third in `SOURCES` with `N2A_SOURCE_BASE_METRUYENCHU_COM_VN`.
- `src/core/sources/index.test.ts`: order `["webnovel-vn", "truyenhh-com", "metruyenchu-com-vn"]`; with `N2A_E2E=1` and only the new variable, only `metruyenchu-com-vn` (and its `owns` uses the test base). Seen FAIL before the registration, PASS after.
- `scripts/e2e/lib/metruyenchu-server.mjs`: `startMetruyenchuServer()` → `{ base, requests, setState, close }`, `useMetruyenchuEnv(base)` (sets `N2A_E2E`, the new base, `N2A_SOURCE_MIN_GAP_MS=20`; deletes the webnovel and truyenhh bases). Serves `robots.txt`, `/` (home.html), `/search?q=` (search.html for "tuyết đầu mùa", else search-empty.html), `/tuyet-dau-mua` (story.html with "Số chương" and `#chapter-list` regenerated: `ul` blocks of 5 `li`, links `/tuyet-dau-mua/chuong-N-e2eCodeN`), chapters: last = chapter-locked.html, 3 = chapter-empty.html, odd = chapter-p.html, even = chapter-br.html; `/media/*` = a tiny WebP. Fixture base `https://metruyenchu.com.vn/` replaced by the local base.
- `scripts/e2e/flows/discover-metruyenchu.mjs`: Discover rows "Truyện hot" and "Truyện đã hoàn thành"; search → card "Tuyết Đầu Mùa" → "Lưu vào thư viện"; waits for toc_done and no `chua-tai`: 8 chapters with text starting "Đoạn giả số 1", chapter 3 `loi-tai` with "Trang không có nội dung chương.", chapter 10 `bi-khoa`; `setState({ chapters: 12 })`, "Kiểm tra chương mới": 12 chapters, 10 and 11 have text, 12 `bi-khoa`, 3 still `loi-tai`; `jobs` empty.
- `scripts/e2e/flows/run-all.mjs`: `"discover-metruyenchu"` after `"discover-truyenhh"`.
- `src/core/sources/metruyenchu-com-vn.network.test.ts`: suggestions non-empty row; search finds `/tuyet-dau-mua`; toc has 10; chapter 1 `ok` ≥ 1,000 chars; chapter 10 `locked`; chapter urls from `toc` (cached once). 60 s timeouts (site measured 6–13 s per page). Checked only by typecheck, not run.
- Docs: README (source list + metruyenchu limits: last chapter locked, finished stories may miss the ending, blank chapters show a download error), AGENTS.md (module, fixtures, capture script only on the user's machine because of Cloudflare, env var, `#formcode` = `locked` and never fetch a code, empty text only for a really blank page, flow/server, network test), ROADMAP (Đã xong line, "Sau này" source line, §5 block with all "Để lại sau" items of the spec plus "chưa thử tải hàng trăm chương liên tục", §6 log row, §7 spec link), thiet-ke-he-thong (module row, `builtinSources` row, server row, E2e line).

## Verification

- `npx vitest run src/core/sources/index.test.ts`: FAIL (3) before registering, PASS (3) after.
- `npm run typecheck`: clean. `npx vitest run`: 91 files, 1454 passed, 1 skipped.
- `npm run build:app && npm run build:e2e-tools && N2A_PROVIDER=fake xvfb-run -a node scripts/e2e/flows/discover-metruyenchu.mjs`: all 11 lines ok, `discover-metruyenchu OK`, exit 0 (real Electron under xvfb).
- Regression: `discover-truyenhh.mjs` and `discover.mjs` also pass.
- Not run (per instructions): `test:network`, the capture script, full `npm run check`/`test:e2e:flows`.

## Concerns

- None blocking. The generated chapter links (`chuong-N-e2eCodeN`) are not the fixture's real codes; the server only answers those, so the module's url handling is exercised end to end with codes, not with the fixture's original ones.
