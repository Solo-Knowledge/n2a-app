# Task 3 report

Changed: styles.css (--drawer, overlay rules, chapter columns, last row, focus rule), StoryScreen.tsx (header labels, status column, length column, merged status line, `last` row), ChapterDrawer.tsx, main.tsx (data-input), view.ts + view.test.ts (statusOf never null, chapterLength, drawerStatusText), layout.mjs, discover.mjs.

Notes:
- Row status for "co-audio" no longer carries the length; the drawer adds it via drawerStatusText ("Có audio · 12:35").
- Tools (grip/edit/delete) are absolutely placed at the right edge, pointer-events none until hover/focus-within.
- Head uses scrollbar-gutter: stable with overflow hidden so columns line up with rows.
- layout.mjs at 1366 compares main with the measured menu width (204.9), not a rounded 205.

Tests: typecheck OK; vitest 1281 passed; e2e under xvfb (2800x1200 screen): all flows (run-all list incl. layout, paging, discover incl. 1920 check, discover-truyenhh, source-check, clean, cache, update) and test:e2e:app OK.
