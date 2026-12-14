# Task 8 report
- view.ts: fetchBadge(c incl. id, downloadingId), sourceHeader, canSelectForAudio, editLockedWhileToc, visibleWindow (+ tests first, 53 pass).
- StoryScreen: source header, toc line "Đang tải mục lục k/n …", "Thử lại các chương lỗi", alert strip + "Tải tiếp", per-chapter labels, "Thử lại" with reason in title, edit lock (remove/reorder/add/drop disabled, "đang tải mục lục"), checkbox disabled without text.
- JobsScreen: "Tải chương" block above jobs (click opens story). LibraryScreen: source name tag + "Đang tải" pill (listStories now returns `source`); convertAll uses jobCreatedMessage. JobsScreen's other actions have fixed texts (no job-count message), left as is.
- Step 4: NOT measured (no display/dev window). Unwindowed list = ~3,635 x ~12 = ~40k DOM nodes, far above 1,000, so windowing was implemented: fixed 44px rows, only visible rows + overscan 10, padding top/bottom spacers, only when > 300 chapters (WINDOW_FROM). Selection is by id order so shift+click range still works across unrendered rows. Limits: drag-reorder to an unrendered row is not possible (keyboard reorder works); a focused row scrolled out loses focus. Real scroll smoothness unverified, needs a human.
- Validation: typecheck, vitest (780 pass), build:app green.

## Fix round
- Shift+click order now `selectableOrder(chapters)` (view.ts, only chapters passing canSelectForAudio); test "shift+click range skips chapters without text".
- ArrowUp indentation restored; `.chapters.windowed { overflow-anchor: none }`; windowed `.chapter-meta` is nowrap with no overflow clipping (title column shrinks instead), so "Thử lại" is not clipped.
- Command: npm run typecheck && npx vitest run && N2A_OUT_DIR=<tmp> npm run build:app -> 57 files, 781 tests pass, build ok.
