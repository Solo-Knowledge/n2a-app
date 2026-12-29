# Task 2 report
Implemented menuMode (view.ts + 8-combination test), menu.tsx (MenuProvider/useMenu/useNarrowLimit/MenuToggle), Sidebar (Ẩn menu, over mode with shade, useLayer, focus, Esc), MenuToggle in PageHead/Library/Story (incl. error/loading), CSS (--menu, hidden/over, main full width, 720px text/inputs, main.setup kept), AssetsScreen now wrapped in <main> (it had none), nav helpers, flows/layout.mjs + run-all.
Design: userHidden is only written by toggle/hide when not narrow; narrow/popped are separate state, so resizing never changes the user's choice (verified in layout e2e incl. relaunch via localStorage). Mode classes set via classList (the chapter drawer also edits .app classes).
Tests: typecheck OK, npm test 1279 passed, e2e layout/paging/discover/test:e2e:app (xvfb) OK.
Notes: nav helper waits for item or "Hiện menu" first. Drawer width rules not touched (not in this task).
