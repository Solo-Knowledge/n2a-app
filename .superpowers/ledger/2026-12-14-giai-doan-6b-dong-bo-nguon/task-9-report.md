# Task 9 report

Done: view.ts (statusOf conflict/gone/retry-locked, checkLine, syncLine, plus syncAsk, sourceWorkText), StoryScreen (toolbar, options, status line, Dừng, Đã xem, menu "Thêm lại chương đã xoá (N)", dot "mới", row buttons), ChapterDrawer (conflict box with two buttons, Thử mở lại), LibraryScreen ("+N mới" badge), JobsScreen ("· Kiểm mục lục k/n", "· Đồng bộ k/n"), styles.css.
Also: core `listStories` now returns `newChapters` (needed by the library card).
Last check summary is kept in StoryScreen local state (from check-done events while the screen is open); sync-done shows syncLine as a toast.
gone + co-audio: text "Có audio · mm:ss · Không còn ở nguồn"; gone + lech/mat-file/job keeps the audio/job label.
`npm run check` (N2A_OUT_DIR=dist/tmp-check, removed after): typecheck, vitest, build app, build e2e tools, smoke all green. E2e with Electron was not run.

## Cần người kiểm tra
- Bố cục hàng nút, ô "Tự kiểm"/"Tự tạo audio chương mới", dòng trạng thái, nút Dừng/Đã xem.
- Menu "Đồng bộ nội dung" (form khoảng chương) và hộp xác nhận.
- Chấm "mới" (.new-dot) và nhãn "+N mới" ở góc phải thẻ truyện (không đè nhãn "Đang làm"/"lệch").
- Hộp "Khác nguồn" trong ngăn chương, nút "Thử mở lại".
- Dòng job "Kiểm mục lục k/n" hiện đúng tiến độ.

## Fix (review)
Added a `listStories` test for `newChapters` (library.test.ts) and `checkLine` tests for gone/back/reordered and error with `checkedAt` null. There is no `StoryListItem` type in `src/shared/ipc.ts`; the overview type is inferred from `listStories`, so it includes the field. Typecheck and library.test.ts + renderer tests green (141).
