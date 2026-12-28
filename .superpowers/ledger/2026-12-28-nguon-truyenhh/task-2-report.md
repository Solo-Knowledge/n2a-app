# Task 2 report
Script scripts/capture-fixtures-truyenhh.mjs; ran OK (7 "saved" lines, site answered 200, UA n2a/<version>, 2 s gap).
Fixtures in src/core/sources/fixtures/truyenhh-com/ (robots.txt + 7 html). Only #th-main kept (home: .home-decu + .home-hot).
Checks: grep for real names empty; "Đoạn giả số" appears 12 times in chapter-open; descriptions/.sr-intro = "Mô tả giả.".
Skimmed chapter-open: remaining text is UI chrome, story title, chapter title ("Ngụy trang"), counts - metadata, not story text.
Selectors present: shelf-item, truyen-col, sr-item, empty-search-state, data-total, chuong-row, chuong-pager, rh-chuong, chuong-content.
Script's robots matcher also understands * and $; /?s= exempt with a comment pointing to the spec.
