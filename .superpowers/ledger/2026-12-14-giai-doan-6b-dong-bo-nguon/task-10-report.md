# Task 10 report
- fixture-server.mjs: `setState({lastChapter, openUpTo, gone, changed})`; toc pages are now generated (20 chapters/page, titles "Chương giả N", gone left out, last page up to lastChapter). Needed because the old static server returned the same 20 entries on every middle page, which the new trust rule rejects as duplicate urls.
- New flow scripts/e2e/flows/source-check.mjs (added to run-all.mjs): save story, check (+2, 21-22 unlocked, ch5 gone, "+N mới" badge), hand edit + sync all -> "Khác nguồn", ch2 updated, "Giữ bản của tôi", close mid "kiểm mục lục" -> count unchanged, rerun reaches "Đã kiểm".
- Ran: build:e2e-tools, build:app, source-check flow (all ok), `xvfb-run npm run test:e2e:flows` (all 7 flows OK incl. discover), `npm run check` (green, smoke OK).
- NOT run: `npm run test:network` (hits real webnovel.vn) -> for a human; ROADMAP has an unchecked item for it.
- Docs: thiet-ke-he-thong §10, nghiep-vu BR-13..19, README, ROADMAP ticks, AGENTS.md 6b bullet.
- Not run: scripts/e2e/packaged.mjs, installer e2e (Windows).

## Final-review fix wave
- I1: syncStory catches any non-stop error per chapter (local EPERM etc. too) -> counted failed, flag cleared, run continues. Test with injected rename EPERM.
- I2: markTocDone sets checked_at = COALESCE(checked_at, now). Test added.
- M2: syncStory uses TRANSIENT_STREAK: 5 consecutive SourceTransient stop the sync, set the story fetch_error + story-error, keep the remaining (and the current) sync_wanted flags. Test added.
- Task 10 review: fixture server got `setTocDelay`; flow step 6 uses setDelay(300) + setTocDelay(150), reset to 0 after close; AGENTS.md line updated.
- Ran: typecheck, full vitest (902 pass), rebuild + `xvfb-run test:e2e:flows` (7/7 OK). NOT run: scripts/e2e/packaged.mjs (needs a packaged build; not feasible here), test:network.
