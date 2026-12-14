# Task 3 report
- Commit: feat(sources): nguon webnovel-vn ... (HEAD of giai-doan-6a-discover)
- Fixtures captured live (robots allows all needed paths for `*`; n2a UA, 2 s gaps). Scripts/styles/svg stripped; chapter-open body = 12 fake paragraphs; all descriptions/meta = "Mô tả giả."; also removed `.storypush` and `.blog-content p` (site promo blurbs about other books). grep for real names (Lục Giang Tiên, Đại Lê Sơn, ...) = 0 in all fixtures. robots.txt fixture is the real one (no story text).
- Tests: webnovel-vn.test.ts 10 pass; network test 4 pass (`npm run test:network -- webnovel`); typecheck clean; full vitest 54 files / 726 tests pass.
- Notes: story() reports chapters = data-max*20, approx=true as the brief's test demands, though the page also shows the exact "3635 chương" (search cards do carry the exact number in `chapters`). Pager missing + chapter list present => 1 page. Tests were written together with the implementation (no separate observed red run). owns() = prefix of base with trailing "/" (rejects http, host suffix tricks, userinfo).
- Added AGENTS.md notes on fixtures and the network test.
