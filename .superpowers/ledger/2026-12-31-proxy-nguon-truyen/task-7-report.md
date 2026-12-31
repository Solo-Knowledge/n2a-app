# Task 7 report: Giao diện phần 1 và e2e với IP nhà

Status: DONE_WITH_CONCERNS (minor; see Concerns)
Commit: 925b5ea `feat(ui): giới hạn, đề xuất và thông báo nguồn bị chặn`

## What was done

### view.ts (pure, tested)
- `switchedText(e)`:
  - `limited`/`refused` give `<name> chặn IP 1.2.3.4, chuyển sang 5.6.7.8` (home reads "IP nhà").
  - Every other fault gives `Không kết nối được qua 1.2.3.4, chuyển sang 5.6.7.8`.
- `blockedNotice(stop, { limit, ipCount, canPickProxy }, clock)`:
  - For `limited`/`refused`:
    - title `Đã dừng tải từ <name>: IP nhà bị chặn`, or `…: cả 15 IP đều bị chặn` when there are several IPs;
    - lines `Gần nhất: IP x (HTTP 429), sau 20 lượt trong 1 phút.`, then `suggestionText`, then `IP sớm nhất dùng lại được lúc HH:MM.`. A perHour suggestion uses `h` and "1 giờ".
    - actions: `apply` only for a `set` suggestion, then `edit` and `keep`, then `pick-proxy` only when `canPickProxy`.
  - `broken`: `<name> đang hỏng (HTTP 503)`. The status is read back from the stop message, because the stop row stores no status and the schema must not change.
  - `proxy`: the message as it is, plus the retry line. Actions `keep` (and `pick-proxy` when allowed).
  - `network`/`layout`: the `stopText` text, action `keep`.
- `stopText` handles `broken` too.
- New `SourceStopView` and `NoticeAction` types.
- `limitInput(field, text)` reads one Settings box:
  - empty means no limit;
  - "6.000" is read as 6000;
  - anything else gives the error `Từ 1 đến <LIMIT_MAX>` (LIMIT_MAX comes from `core/sources/limits`).
- The text of `waitText` (`Đã đạt giới hạn tải, tiếp tục lúc …` / `Đang kiểm proxy…`) was already done in Task 5. No "thử lại lần 1/2" text was left in the renderer.

### UI
- `SourceBlockedNotice.tsx` (new):
  - loads `sourceStops` and `sourceLimits`, and shows one `role="alert"` block per stopped source. The `source` prop limits it to one source; `null` shows nothing.
  - Buttons follow `actions`:
    - "Áp dụng và tiếp tục" calls `applySuggestion(…, true)`;
    - "Tự chỉnh…" calls `onEdit(source)`;
    - "Giữ nguyên, tiếp tục" (only "Tiếp tục" for the other kinds) calls `resumeSource`;
    - "Chọn proxy…" is never shown yet.
  - Adds "Còn N truyện chưa kiểm." when daily checks wait.
  - `source-ip` events become small `role="status"` lines, keeping only the newest line per source.
  - If `sourceLimits` fails (unreadable config.json), the notice still shows, without the suggestion.
- Library: the old `.source-stops` block, which showed only stops with waiting checks, is replaced by the notice for every stopped source.
- Story screen: shows the notice for the story's source only.
- Settings, card "Nguồn truyện":
  - the notice; there, "Tự chỉnh…" focuses the source's boxes;
  - under each source, `SourceLimitRow`:
    - three boxes (lượt/giây, lượt/phút, lượt/giờ; empty = no limit, placeholder "Không giới hạn") with the error shown at the box;
    - **Lưu**, **Về mặc định**;
    - a suggestion block with **Áp dụng**, **Áp dụng và tiếp tục** (only while the source is stopped) and **Bỏ qua**.
  - A reload only refreshes the boxes the user has not typed in since the last save.
  - An error from `sourceLimits` (unreadable config.json) shows as an error line; nothing else breaks. This is carry-over (c).
- App: the Settings screen takes `source`. `openSourceSettings(source)` opens Settings at "set-sources" and focuses that source's boxes. Library and StoryScreen get it as a prop.
- Discover: the suggestions "Thử lại" and StoryDetail's two "Thử lại" (load and save) call `retrySource` before calling again.
- styles.css: classes for the notice, limit boxes and suggestion. No emoji; icons are from lucide.

### Carry-overs from Task 6
- (a) `api.ts` `syncSource` and `downloadChapters` now wake the downloader when the call cleared a stop (fewer `sourceStops` after than before), even when nothing was queued.
- (b) `controller.tellStop` adds the suggestion only for the `limited`/`refused` kinds.
- (c) Handled in the UI, see Settings above.

### e2e
- `harness.mjs`:
  - `fastSources(cfgDir)` writes `perSecond: 100` for webnovel-vn, truyenhh-com and metruyenchu-com-vn into config.json and keeps the other keys.
  - `start()` calls it unless `opts.defaultLimits`.
- `N2A_SOURCE_MIN_GAP_MS` is removed from discover, source-check, source-stop, truyenhh-server, metruyenchu-server and packaged.mjs. packaged.mjs calls `fastSources` after `initLibrary`. `git grep N2A_SOURCE_MIN_GAP_MS -- scripts` finds nothing.
- `fixture-server.mjs`:
  - `setLimitPerIp({ calls, retryAfter } | null)` counts per `req.socket.remoteAddress` over one minute, robots.txt left out. The request over the limit blocks that address for `retryAfter` seconds, with a 429 and Retry-After.
  - `setState({ lastPage })` makes the toc shorter (it was a fixed 182 pages).
- `flows/source-limit.mjs` (new, added to run-all) runs with default limits on a 40-chapter story. The story is saved through `window.n2a.invoke("discoverSave")` rather than the Discover page, so every request in that minute belongs to the story and m is the same on every run.
  1. The stop notice and Settings both show "16 lượt/phút". No request for 3 s.
  2. After reopening the app, the notice is still there and no request goes out.
  3. `setLimitPerIp(null)`, then "Áp dụng và tiếp tục": config.json has `perMinute: 16`, and the story shows "Đã đạt giới hạn tải, tiếp tục lúc HH:MM".
  4. Typing 6000 lượt/phút in Settings and pressing Lưu: the download goes on after 201 ms (under 5 s), without reopening the app, and all 40 chapters finish (Review Focus 2).
- `source-stop.mjs`:
  - the story line locator is now `.fetch-state:not(.blocked-notice)`, because the notice also uses `.fetch-state`;
  - step 5 now uses the notice ("Giữ nguyên, tiếp tục", "Còn 1 truyện chưa kiểm."), since "Tiếp tục kiểm tra" is gone.

## Tests / TDD evidence
- view.test.ts: I wrote 7 new tests first. They failed with "blockedNotice/limitInput is not a function", and stopText returned the raw message for `broken`. After the code was written, all of `src/renderer` passed (143).
- controller.test.ts, new tests, written before the fixes:
  - "a layout stop carries no suggestion…" failed: the suggestion text was given;
  - "downloadChapters/syncSource with nothing to queue still lets the IP go early when it cleared a stop" (`test.each`) failed: resumeEarly was called 0 times. The test turns `ctl.tick` into a no-op to play a watch step that is already busy. Without that, the tick after every write command hid the gap.
  - All three pass after the fixes.
- Final runs:
  - `npm test`: 98 files, 1676 passed, 1 skipped;
  - `npm run typecheck`: passes.
- E2e: the Electron binary was missing, so I installed it with `node node_modules/electron/install.js`, which downloads from the Electron release, not from a story site. All runs used `xvfb-run -a` and `N2A_OUT_DIR=dist`:
  - `node scripts/e2e/flows/source-limit.mjs`: OK, every line `ok`.
  - `npm run test:e2e:flows`: all 20 flows OK, source-limit included.
  - `npm run test:e2e:app`: app e2e OK, worker-fail OK.
  - `packaged.mjs`: only a syntax check (`node --check`). It needs a packaged build and is not in CI.

## Files
- New: `src/renderer/src/SourceBlockedNotice.tsx`, `scripts/e2e/flows/source-limit.mjs`
- Changed: `src/renderer/src/{view.ts,view.test.ts,SettingsScreen.tsx,StoryScreen.tsx,LibraryScreen.tsx,DiscoverScreen.tsx,StoryDetail.tsx,App.tsx,styles.css}`, `src/main/{api.ts,controller.ts,controller.test.ts}`, `scripts/e2e/lib/{harness,fixture-server,truyenhh-server,metruyenchu-server}.mjs`, `scripts/e2e/flows/{run-all,discover,source-check,source-stop}.mjs`, `scripts/e2e/packaged.mjs`

## Concerns
1. The story screen now shows two continue buttons while the source is stopped: the story line's "Tiếp tục" (`resumeFetch`) and the notice's "Giữ nguyên, tiếp tục" (`resumeSource`). Both work. This is a UX choice someone may want to merge.
2. The `broken` status comes from parsing "HTTP nnn" out of the stop message, because the stop row has no status column. Without a match it reads just "<name> đang hỏng".
3. The "Gần nhất … sau N lượt trong 1 phút/giờ" line uses `h` and "giờ" only for a perHour suggestion, the same rule as `suggestionText`. The brief does not fix this.
4. The library notice replaced "Tiếp tục kiểm tra" with "Giữ nguyên, tiếp tục" (or "Tiếp tục"), plus a "Còn N truyện chưa kiểm." line.
5. `useLive` reloads `sourceLimits` (which reads config.json) on every app event, at most every 100 ms. That is cheap, but it happens often while downloading.
6. Docs are for Task 15:
   - AGENTS.md still mentions `N2A_SOURCE_MIN_GAP_MS` and "Tiếp tục kiểm tra";
   - the e2e list should name `source-limit.mjs`, `fastSources` and `setLimitPerIp`.

## Needs a human check
- How the notice, the Settings limit boxes and the suggestion block look, with real eyes: layout at narrow widths, and focus after "Tự chỉnh…".
- Settings with a broken config.json: the error line shows and the rest of Settings still works. I did not check this by hand.
- Nothing ran on Windows.
