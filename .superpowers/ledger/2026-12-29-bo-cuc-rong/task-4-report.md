# Task 4 report
- SpeechEditor is now `<main class="compare" aria-label="So sánh và sửa bản đọc" data-holds-text>`; row 1: MenuToggle, back, title, note, Huỷ, Lưu; row 2: nav buttons, status, "Bỏ hết sửa tay". Uses useNarrowLimit(1200), useLayer+Esc, useCloseGuard, useLeaveGuard.
- StoryScreen keeps `compare` state; story `<main hidden>` stays mounted (page/filter/ticks kept); drawer closed; list scrollTop saved/restored; closing reopens drawer pinned by chapter id (`ChapterDrawer.chapterId`, `onCompare`).
- UpdateBanner: no auto-install if `[role="dialog"], [data-holds-text]`. Manual install goes through `leave` and asks.
- Modal `full` removed; CSS for compare added, `main[hidden]`.
- menu.tsx: `narrow` derived from the current limit (no stale render).
- speech-merge.ts: added ResizeObserver on host (menu hide/show changes host width without window resize; rows misaligned otherwise).
- Menu toggle does not ask (it cannot lose text); nav items and queue job do (via `leave`), tested.
- E2E: speech, clean, update (new compare case), layout, paging and all of flows/run-all pass under xvfb. typecheck + vitest (1281) pass. Did not run app.mjs/worker-fail.
