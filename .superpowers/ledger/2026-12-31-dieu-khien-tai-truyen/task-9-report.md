# Task 9 report

Commit: f07fe17 `test(e2e): dừng và tiếp tục việc tải; docs: quy tắc tải mới`

## Done
- `scripts/e2e/lib/fixture-server.mjs`: `setLimit({ after, retryAfter } | null)`: after `after` more requests (robots.txt not counted and never limited) every page answers 429 + `Retry-After`; the 429 answers are listed in the new `limited` array.
- `scripts/e2e/flows/source-stop.mjs` (new), added to `run-all.mjs` after `source-check`. Steps 1-5 of the brief.
- Old flows (`source-check`, `discover`, `discover-truyenhh`, `discover-metruyenchu`): ran unchanged and passed, no edit needed (Task 8 kept `.source-line` on the status text and the button names they use).
- `scripts/smoke.mjs`: expected schema after lifting v9 was 16, now 17 (smoke failed before this fix: Task 3 raised the schema but `npm run check` with smoke had not been run).
- Docs (Vietnamese): `nghiep-vu.md` BR-10 (toc remembers its page), BR-11 (new error table, three kinds of stop, Dừng/Tiếp tục), BR-15 (daily check probes one locked chapter), BR-19 (once a day, tail only, new day clears limited/network stops, "Tiếp tục kiểm tra"), new BR-20 (Tải nội dung). `thiet-ke-he-thong.md`: `PoliteClient` row rewritten, `openToc`/`TocReader`, `source-stop.ts`, scheduler (`RANK`), `checkTail`/`TocCache`, schema 17, app commands, `dailyChecks`; `DUE_SCAN_MS`, `CHECK_INTERVAL_MS`, `stopSourceWork`, 5/15/45/120 s removed. `ROADMAP.md`: row in the phase table, section "Điều khiển việc tải truyện" with checklist, journal line 2026-12-31, proxy as the next step (also in "Sau này"), spec link, date. `AGENTS.md`: current schema 17, 6a line (truyenhh empty chapter, `openToc`), 6b line (work order points to the new paragraph), new "Download control" paragraph, AI proposals "lifted to 17", smoke "to 17". `README.md`: Dừng/Tiếp tục/Tải nội dung paragraph, daily check instead of 12 h.

## E2e actually run here (Linux, xvfb-run -a, Electron 45 binary downloaded with node_modules/electron/install.js)
- `node scripts/e2e/flows/source-stop.mjs`: PASS 4 times (once alone, once in run-all, twice more alone), every line `ok`:
  1. 429 → "giới hạn lượt tải · nên thử lại sau HH:MM"; exactly 1 request limited (no retry, Retry-After 300 > 120); no `loi-tai`; 7 chapters before the limit; no request in 3 s.
  2. Reopen app: still stopped, no request, same texts.
  3. `setLimit(null)` + Tiếp tục: more chapters (7 → 10), none served twice (429 answers not counted).
  4. Dừng with delay 10 s → "Đã dừng", `paused = 1`; picked 2 `chua-tai` chapters (19, 20), Tải nội dung → toast "Đã đưa 2 chương vào hàng chờ tải.", exactly those 2 got text, story still paused; Tiếp tục → toc done, chapters 1–20 have text, no `loi-tai`.
  5. `daily_check`/`checked_at` set to yesterday, +2 chapters, `setLimit({ after: 1, retryAfter: 300 })`, reopen → Library shows "Tiếp tục kiểm tra" with "giới hạn lượt tải … còn 1 truyện chưa kiểm"; `setLimit(null)`, click → +2 chapters, 2 toc pages read (≤ 3), button gone.
- `npm run test:e2e:flows` (19 flows incl. source-stop): all OK (run twice: before and after adding source-stop).
- `npm run test:e2e:app` (app.mjs + worker-fail.mjs): OK.
- `N2A_OUT_DIR=<tmp> npm run check`: PASS (typecheck, 92 test files 1566 passed 1 skipped, build:app, build:e2e-tools, smoke OK).
- Not run: `test:e2e:packaged`, installer e2e (Windows), network tests.

## Concerns
- The smoke fix (16 → 17) belongs to Task 3 but was only caught here.
- Docs describe the code as read from the commits; the "Đang ở đâu" row of ROADMAP still names 7b as the phase in progress (unchanged).
